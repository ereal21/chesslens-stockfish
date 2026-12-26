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
  const kings = { w: null, b: null };
  const inventory = () => ({ total: 0, p: 0, n: 0, r: 0, q: 0, b0: 0, b1: 0 });
  const material = { w: inventory(), b: inventory() };
  for (const row of chess.board()) for (const p of row) if (p) {
    const side = material[p.color];
    side.total++;
    if (p.type === 'k') kings[p.color] = p.square;
    else if (p.type === 'b') side['b' + ((p.square.charCodeAt(0) + Number(p.square[1])) % 2)]++;
    else side[p.type]++;
  }
  for (const color of ['w', 'b']) {
    const side = material[color];
    if (side.total > 16 || side.p > 8) throw new Error('Too many pieces detected. Correct the board preview.');
    // Captures can hide earlier promotions, so only reject when a lower bound is impossible.
    // Each original bishop stays on its own square color for its entire life.
    const extra = (have, original) => Math.max(0, have - original);
    const required = extra(side.q, 1) + extra(side.r, 2) + extra(side.n, 2) +
      extra(side.b0, 1) + extra(side.b1, 1);
    const promotionBudget = 8 - side.p;
    if (required > promotionBudget) throw new Error((color === 'w' ? 'White' : 'Black') +
      ' has pieces requiring more promotions than missing pawns. Check the board preview.');
  }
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

const squareAt = i => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8));
const cells = placement => placement.replace(/\//g, '').replace(/[1-8]/g, n => '.'.repeat(Number(n)));
function changes(before, after) {
  const changed = [];
  for (let i = 0; i < 64; i++) if (before[i] !== after[i]) changed.push(i);
  return changed;
}
// Each side moves at most once in this search. The mover's source must change:
// even if the opponent lands there next, its piece is a different color.
function legalFromChanged(board, before, changed) {
  const own = board.turn() === 'w' ? /[A-Z]/ : /[a-z]/;
  const moves = [];
  for (const i of changed) if (own.test(before[i])) {
    moves.push(...board.moves({ square: squareAt(i), verbose: true }));
  }
  return moves;
}
function castleSide(board, rookMove) {
  if (rookMove.piece !== 'r' || rookMove.captured) return false;
  const home = board.turn() === 'w' ? '1' : '8';
  const flag = rookMove.from === 'h' + home && rookMove.to === 'f' + home ? 'k'
    : rookMove.from === 'a' + home && rookMove.to === 'd' + home ? 'q' : null;
  return !!flag && board.moves({ square: 'e' + home, verbose: true }).some(m => m.flags.includes(flag));
}
function trackPosition(previousFen, placement, turn) {
  let board;
  try { board = new Chess(previousFen); } catch { return null; }
  const before = cells(previousFen.split(' ')[0]), target = cells(placement);
  const changed = changes(before, target);
  if (!changed.length) return !turn || turn === board.turn() ? { fen: previousFen, moves: [] } : null;
  if (changed.length > 8) return null;
  const firstMoves = legalFromChanged(board, before, changed);
  if (!turn || turn !== board.turn()) for (const first of firstMoves) {
    if (first.after.split(' ')[0] === placement) {
      const match = { fen: first.after, moves: [first.san] };
      // A rook can land first in a board animation. The caller may briefly
      // retain the old FEN to distinguish O-O/O-O-O from a real rook move.
      if (castleSide(board, first)) { match.castleIntermediate = true; match.castleBaseFen = previousFen; }
      return match;
    }
  }
  let match = null;
  if (!turn || turn === board.turn()) for (const first of firstMoves) {
    const afterFirst = cells(first.after.split(' ')[0]), remaining = changes(afterFirst, target);
    if (remaining.length < 2 || remaining.length > 4) continue;
    const next = new Chess(first.after);
    for (const second of legalFromChanged(next, afterFirst, remaining)) {
      if (second.after.split(' ')[0] !== placement) continue;
      if (match) return { unmatched: true, ambiguous: true, note: 'More than one legal move sequence fits this board. The previous position was kept.' };
      match = { fen: second.after, moves: [first.san, second.san] };
      if (castleSide(next, second)) { match.castleIntermediate = true; match.castleBaseFen = first.after; }
    }
  }
  return match;
}

function findContinuation(previousFen, placement, turn) {
  return trackPosition(previousFen, placement, turn)?.fen || null;
}

function resolvePosition({ squares, turn = 'w', previousFen, castling = '-', ep = '-', overrideState = false, tracking = false }) {
  if (!['w', 'b'].includes(turn)) throw new Error('Choose White or Black to move.');
  const placement = placementFromSquares(squares);
  if (previousFen && !overrideState) {
    // When tracking a known board, the last displayed turn may be stale.
    // Infer it only from a legal transition, even for a manual recapture.
    const tracked = trackPosition(previousFen, placement);
    if (tracked?.fen) return { ...tracked, note: 'Position tracked; castling and en passant preserved.' };
    if (tracked?.ambiguous) {
      if (tracking) return tracked;
      throw new Error(tracked.note);
    }
    if (looksLikeCastle(previousFen, placement)) {
      const note = 'The previous position does not permit that castle. Check the original castling rights and whether the king was in, crossed, or entered check.';
      if (tracking) return { unmatched: true, note };
      throw new Error(note);
    }
    if (tracking) return { unmatched: true, note: 'No legal move sequence matched. Retaining the last confirmed board. For a new game, reset the board, then capture its starting position.' };
  }
  let fen, note;
  if (!overrideState && placement === START_PLACEMENT) {
    fen = new Chess().fen();
    note = 'Starting position: White moves first.';
  } else {
    // A picture cannot establish rights or the en passant square. Only trust
    // those controls when the user explicitly supplied the position details.
    if (!overrideState) { castling = '-'; ep = '-'; }
    if (!/^(?:-|K?Q?k?q?)$/.test(castling) || !castling) throw new Error('Invalid castling rights.');
    if (!/^(?:-|[a-h][36])$/.test(ep)) throw new Error('En passant must be a square such as e3 or e6, or a dash.');
    fen = `${placement} ${turn} ${castling} ${ep} 0 1`;
    note = overrideState ? 'Using the position details you supplied.' : 'New position: castling and en passant are unknown. Set them in Position details if available.';
  }
  validatePosition(fen);
  return { fen, note };
}
// A four-square castle silhouette is not evidence that the side still has
// castling rights. The legal chess.js matcher above must certify the move.
function looksLikeCastle(previousFen, placement) {
  const [previous, side] = previousFen.split(' ');
  const before = cells(previous), target = cells(placement), offset = side === 'w' ? 56 : 0;
  const king = side === 'w' ? 'K' : 'k', rook = side === 'w' ? 'R' : 'r';
  for (const [rookFile, kingTo, rookTo] of [[7,6,5],[0,2,3]]) {
    if (before[offset + 4] !== king || before[offset + rookFile] !== rook ||
        before[offset + kingTo] !== '.' || before[offset + rookTo] !== '.') continue;
    const after = before.split('');
    after[offset + 4] = after[offset + rookFile] = '.';
    after[offset + kingTo] = king; after[offset + rookTo] = rook;
    if (after.join('') === target) return true;
  }
  return false;
}

function describeAnalysis(fen, engineResult) {
  const board = validatePosition(fen);
  if (!engineResult.bestmove || ['(none)', '0000'].includes(engineResult.bestmove)) {
    return { terminal: true, title: board.isCheckmate() ? 'Checkmate' : board.isStalemate() ? 'Stalemate' : 'No legal move', fen };
  }
  const names = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
  const play = (b, uci) => {
    if (typeof uci !== 'string' || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) throw new Error('Invalid engine move.');
    const move = b.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (move.lan !== uci) throw new Error('Invalid promotion in engine move.');
    return move;
  };
  const step = m => ({ san: m.san, from: m.from, to: m.to, color: m.color, fen: m.after });
  const comparable = c => c.score?.type === 'cp' && Number.isFinite(c.score.value) &&
    !c.score.bound && !c.score.lowerbound && !c.score.upperbound && Number.isInteger(c.depth) && c.depth > 0;
  const candidates = [], seen = new Set();
  for (const candidate of [engineResult, ...(engineResult.candidates || [])]) {
    const u = candidate.bestmove;
    if (!u || seen.has(u)) continue;
    try {
      const b = new Chess(fen), m = play(b, u), steps = [step(m)];
      if (Array.isArray(candidate.pv) && candidate.pv[0] === u) {
        for (const token of candidate.pv.slice(1, 16)) {
          try { steps.push(step(play(b, token))); } catch { break; }
        }
      }
      seen.add(u);
      const delta = comparable(candidate) && comparable(engineResult) && candidate.depth === engineResult.depth ?
        candidate.score.value - engineResult.score.value : null;
      const description = names[m.piece] + ' ' + m.from + ' to ' + m.to +
        (m.promotion ? '; promote to ' + names[m.promotion].toLowerCase() : '');
      candidates.push({ rank: candidates.length + 1, san: m.san, from: m.from, to: m.to, color: m.color,
        score: candidate.score, depth: candidate.depth, delta, steps, line: steps.map(s => s.san).join('  '), description });
    } catch (error) {
      if (candidate === engineResult) throw new Error('The engine returned an illegal move.');
    }
  }
  const first = candidates[0];
  return { ...engineResult, candidates, san: first.san, from: first.from, to: first.to,
    color: first.color, description: first.description, line: first.line, fen };
}
module.exports = { placementFromSquares, resolvePosition, validatePosition, describeAnalysis, findContinuation };
