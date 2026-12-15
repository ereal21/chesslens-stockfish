const { Chess, validateFen } = require('chess.js');
const START_PLACEMENT = new Chess().fen().split(' ')[0];

function placementFromSquares(squares) {
  const ranks = [];
  for (let rank = 8; rank >= 1; rank--) {
    let line = '', empty = 0;
    for (const file of 'abcdefgh') {
      const piece = squares[file + rank];
      if (!piece) { empty++; continue; }
      if (!/^[wb][pnbrqk]$/.test(piece)) throw new Error(`Unknown piece on ${file}${rank}.`);
      if (empty) { line += empty; empty = 0; }
      line += piece[0] === 'w' ? piece[1].toUpperCase() : piece[1];
    }
    if (empty) line += empty;
    ranks.push(line);
  }
  return ranks.join('/');
}

function validatePosition(fen) {
  const validation = validateFen(fen);
  if (!validation.ok) throw new Error(`Check the board: ${validation.error}`);
  const chess = new Chess(fen);
  const kings = { w: null, b: null }, counts = { w: 0, b: 0, wp: 0, bp: 0 };
  for (const row of chess.board()) for (const p of row) if (p) {
    counts[p.color]++;
    if (p.type === 'p') counts[p.color + 'p']++;
    if (p.type === 'k') kings[p.color] = p.square;
  }
  if (counts.w > 16 || counts.b > 16 || counts.wp > 8 || counts.bp > 8) throw new Error('Too many pieces detected. Correct the board preview.');
  if (Math.abs(kings.w.charCodeAt(0) - kings.b.charCodeAt(0)) <= 1 && Math.abs(+kings.w[1] - +kings.b[1]) <= 1) {
    throw new Error('The kings cannot be next to each other. Check the board orientation and pieces.');
  }
  const waiting = chess.turn() === 'w' ? 'b' : 'w';
  if (chess.isAttacked(kings[waiting], chess.turn())) throw new Error('The side that just moved is in check. Check the pieces or change the side to move.');
  const fields = fen.split(/\s+/);
  if (fields[3] !== '-') {
    const file = fields[3][0], pawnRank = chess.turn() === 'w' ? '5' : '4';
    const previousRank = chess.turn() === 'w' ? '7' : '2';
    const pawn = chess.get(file + pawnRank);
    if (chess.get(fields[3]) || chess.get(file + previousRank) || pawn?.type !== 'p' || pawn?.color !== waiting) {
      throw new Error('The en passant target does not match a pawn that just advanced two squares.');
    }
  }
  for (const [right, king, rook, color] of [['K', 'e1', 'h1', 'w'], ['Q', 'e1', 'a1', 'w'], ['k', 'e8', 'h8', 'b'], ['q', 'e8', 'a8', 'b']]) {
    if (fields[2].includes(right) && (chess.get(king)?.type !== 'k' || chess.get(king)?.color !== color || chess.get(rook)?.type !== 'r' || chess.get(rook)?.color !== color)) {
      throw new Error(`Castling right ${right} does not match the king and rook positions.`);
    }
  }
  return chess;
}

function trackPosition(previousFen, placement, turn) {
  let board;
  try { board = new Chess(previousFen); } catch { return null; }
  const same = fen => fen.split(' ')[0] === placement && (!turn || fen.split(' ')[1] === turn);
  if (same(previousFen)) return { fen: previousFen, moves: [] };
  const firstMoves = board.moves({ verbose: true });
  for (const first of firstMoves) {
    if (same(first.after)) return { fen: first.after, moves: [first.san] };
  }
  if (!turn || turn === board.turn()) for (const first of firstMoves) {
    for (const second of new Chess(first.after).moves({ verbose: true })) {
      if (same(second.after)) return { fen: second.after, moves: [first.san, second.san] };
    }
  }
  return null;
}

function findContinuation(previousFen, placement, turn) {
  return trackPosition(previousFen, placement, turn)?.fen || null;
}

function resolvePosition({ squares, turn = 'w', previousFen, castling = '-', ep = '-', overrideState = false, tracking = false }) {
  if (!['w', 'b'].includes(turn)) throw new Error('Choose White or Black to move.');
  const placement = placementFromSquares(squares);
  if (tracking && previousFen && !overrideState) {
    const tracked = trackPosition(previousFen, placement);
    if (tracked) return { ...tracked, note: 'Tracking both sides from the previous position.' };
    if (placement !== START_PLACEMENT) return { unmatched: true };
  }
  let fen, note;
  if (!overrideState && placement === START_PLACEMENT) {
    fen = new Chess().fen();
    note = 'Starting position · White moves first.';
  } else if (!overrideState && previousFen && (fen = findContinuation(previousFen, placement, turn))) {
    note = 'Position tracked · castling and en passant preserved.';
  } else {
    if (!/^(?:-|K?Q?k?q?)$/.test(castling) || !castling) throw new Error('Invalid castling rights.');
    if (!/^(?:-|[a-h][36])$/.test(ep)) throw new Error('En passant must be a square such as e3 or e6, or a dash.');
    fen = `${placement} ${turn} ${castling} ${ep} 0 1`;
    note = overrideState ? 'Using the position details you supplied.' : 'New position · castling and en passant are unknown. Set them in Position details if available.';
  }
  validatePosition(fen);
  return { fen, note };
}

function describeAnalysis(fen, engineResult) {
  const board = validatePosition(fen);
  if (!engineResult.bestmove || ['(none)', '0000'].includes(engineResult.bestmove)) {
    return { terminal: true, title: board.isCheckmate() ? 'Checkmate' : board.isStalemate() ? 'Stalemate' : 'No legal move', fen };
  }
  const uci = engineResult.bestmove;
  const move = board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (!move) throw new Error('The engine returned an illegal move.');
  const names = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
  const candidates = [];
  const seen = new Set();
  for (const candidate of [{ ...engineResult, bestmove: uci }, ...(engineResult.candidates || [])]) {
    if (!candidate.bestmove || seen.has(candidate.bestmove)) continue;
    try {
      const b = new Chess(fen), u = candidate.bestmove;
      const m = b.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      seen.add(u);
      const rank = candidates.length + 1;
      const line = [m.san];
      for (const step of (candidate.pv || []).slice(1, 8)) {
        try { line.push(b.move({ from: step.slice(0, 2), to: step.slice(2, 4), promotion: step[4] }).san); }
        catch { break; }
      }
      const delta = candidate.score?.type === 'cp' && engineResult.score?.type === 'cp' &&
        candidate.depth === engineResult.depth ? candidate.score.value - engineResult.score.value : null;
      candidates.push({ rank, san: m.san, from: m.from, to: m.to, score: candidate.score, depth: candidate.depth,
        delta, line: line.join('  '), description: `${names[m.piece]} ${m.from} → ${m.to}${m.promotion ? ' · promote to ' + names[m.promotion].toLowerCase() : ''}` });
    } catch { /* Do not display illegal alternatives. */ }
  }
  return { ...engineResult, candidates, san: move.san, from: move.from, to: move.to, color: move.color,
    description: `${names[move.piece]} ${move.from} → ${move.to}${move.promotion ? ` · promote to ${names[move.promotion].toLowerCase()}` : ''}`,
    line: candidates[0]?.line || move.san, fen };
}
module.exports = { placementFromSquares, resolvePosition, validatePosition, describeAnalysis, findContinuation };
