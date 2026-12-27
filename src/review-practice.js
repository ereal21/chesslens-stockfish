'use strict';

const { validatePosition } = require('./position');
const { explainMove, summarizeReview, exactDraw, exactDrawFact } = require('./review-explain');

const LIMIT = 1024;
const CP_GRADES = ['inaccuracy', 'mistake', 'blunder'];
const SIDE = { w: 'White', b: 'Black' };
const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const SAN = /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/;
const fenSyntax = /^[1-8prnbqkPRNBQK/]+ [wb] (?:-|[KQkq]{1,4}) (?:-|[a-h][36]) \d+ \d+$/;

function boardAt(fen) {
  if (typeof fen !== 'string' || fen.length > 128 || !fenSyntax.test(fen)) throw new Error('Invalid position');
  return validatePosition(fen);
}

function tryMove(board, token) {
  if (typeof token !== 'string' || token.length > 12) return null;
  try {
    if (UCI.test(token)) return board.move({ from: token.slice(0, 2), to: token.slice(2, 4), promotion: token[4] });
    if (SAN.test(token)) return board.move(token, { strict: true });
  } catch { /* Invalid or illegal move. */ }
  return null;
}

function safeScore(s) {
  if (!s || (s.type !== 'cp' && s.type !== 'mate') || !Number.isSafeInteger(s.value) ||
      s.bound || s.lowerbound || s.upperbound || (s.type === 'mate' && !s.value)) return null;
  return { type: s.type, value: s.value };
}

function cpGrade(loss) {
  return loss >= 200 ? 'blunder' : loss >= 100 ? 'mistake' : loss >= 50 ? 'inaccuracy' : 'close';
}

function comparable(row, actual, best, terminal) {
  if (!best) return null;
  const a = safeScore(row.bestScore), b = safeScore(row.playedScore);
  if (!a || !b) return null;
  const identical = actual.lan === best.lan;
  const depth = Number.isSafeInteger(row.depth) && row.depth > 0 ? row.depth : null;
  if (identical && terminal && row.comparison === 'on-board-checkmate' &&
      a.type === 'mate' && b.type === 'mate' && a.value === 1 && b.value === 1 && row.quality === 'best') {
    return { quality: 'best', bestScore: a, playedScore: b, cpLoss: null, depth: null };
  }
  if (!depth || (identical ? row.comparison !== 'same-move' : row.comparison !== 'same-root-pair')) return null;
  let quality, cpLoss = null;
  if (identical && a.type === b.type && a.value === b.value) {
    quality = 'best'; if (a.type === 'cp') cpLoss = 0;
  } else if (!identical) {
    if (a.type === 'cp' && b.type === 'cp') {
      cpLoss = a.value - b.value;
      if (!Number.isSafeInteger(cpLoss) || cpLoss < 0) return null;
      quality = cpGrade(cpLoss);
    } else if (b.type === 'mate' && b.value < 0 && !(a.type === 'mate' && a.value < 0)) quality = 'allowed-mate';
    else if (a.type === 'mate' && a.value > 0 && b.type === 'cp') quality = 'missed-mate';
    else if (a.type === 'mate' && b.type === 'mate' && Math.sign(a.value) === Math.sign(b.value)) quality = 'mate-line';
  }
  return quality === row.quality && cpLoss === row.cpLoss ?
    { quality, bestScore: a, playedScore: b, cpLoss, depth } : null;
}

// Reconstruct all output from legal SAN and whitelisted numeric fields. The
// import's filename, PGN tags, comments, and arbitrary renderer text are never
// included, even if they happen to be present in a row object.
function verifiedRow(row) {
  if (!row || !Number.isInteger(row.ply) || row.ply < 1 || row.ply > LIMIT) return null;
  try {
    const source = boardAt(row.beforeFen);
    const beforeFen = source.fen(), moveNumber = source.moveNumber(), color = source.turn();
    if (row.color !== color || row.moveNumber !== moveNumber || !UCI.test(row.playedUci)) return null;
    const actual = tryMove(source, row.playedUci);
    if (!actual || actual.san !== row.san || source.fen() !== boardAt(row.afterFen).fen()) return null;

    const draw = exactDraw(source), bestBoard = boardAt(beforeFen);
    let best = tryMove(bestBoard, row.bestUci);
    if (!best || !UCI.test(row.bestUci) || best.san !== row.bestSan) best = null;
    const bestDraw = best ? exactDraw(bestBoard) : null;
    const normalized = { ...row, playedScore: draw ? { type:'cp', value:0 } : row.playedScore,
      bestScore: bestDraw ? { type:'cp', value:0 } : row.bestScore };
    const assessment = comparable(normalized, actual, best, source.isCheckmate()) ||
      { quality: 'unscored', bestScore: null, playedScore: null, cpLoss: null, depth: null };
    // Never use unscored alternatives as answers or imply they were better.
    if (assessment.quality === 'unscored') best = null;

    const normalizeLine = (tokens, first, proof) => {
      if (!first) return [];
      if (proof) return proof.san ? [first.san, proof.san] : [first.san];
      if (!Array.isArray(tokens) || tokens.length === 0) return [first.san];
      const board = boardAt(beforeFen), out = [];
      for (let i = 0; i < Math.min(tokens.length, 10); i++) {
        const m = tryMove(board, tokens[i]);
        if (!m || (i === 0 && m.lan !== first.lan)) break;
        out.push(m.san);
        if (board.isCheckmate() || board.isStalemate() || board.isInsufficientMaterial()) break;
      }
      return out.length ? out : [first.san];
    };
    return {
      ply: row.ply, moveNumber, color, beforeFen, afterFen: source.fen(), san: actual.san, playedUci: actual.lan,
      bestSan: best?.san || null, bestUci: best?.lan || null,
      bestLine: normalizeLine(row.bestLine, best, bestDraw), playedLine: normalizeLine(row.playedLine, actual, draw),
      draw,
      ...assessment
    };
  } catch { return null; }
}

function verifiedRows(rows) {
  const clean = new Map();
  for (const raw of Array.isArray(rows) ? rows.slice(0, LIMIT) : []) {
    const r = verifiedRow(raw);
    if (r && !clean.has(r.ply)) clean.set(r.ply, r);
  }
  return [...clean.values()].sort((a,b) => a.ply - b.ply);
}

const mateMoves = board => board.moves({ verbose: true }).filter(m => m.san.endsWith('#'))
  .map(m => ({ san: m.san, uci: m.lan }));

function buildDrills(rows) {
  const eligible = verifiedRows(rows).flatMap(r => {
    const board = boardAt(r.beforeFen);
    if (board.isGameOver() || board.moves().length < 2) return [];
    let kind, exact = [];
    if (CP_GRADES.includes(r.quality) && r.cpLoss >= 50 && !r.bestSan?.endsWith('#')) kind = 'compare';
    else if (r.quality === 'missed-mate' && r.bestScore?.type === 'mate' && r.bestScore.value === 1) {
      // Only a mate-in-one is exhaustively provable here. Longer engine mate
      // predictions and defensive mate alternatives are not scored as puzzles.
      exact = mateMoves(board);
      if (!exact.some(m => m.uci === r.bestUci) || exact.some(m => m.uci === r.playedUci)) return [];
      kind = 'mate-in-one';
    } else return [];
    const drill = {
      ply: r.ply, moveNumber: r.moveNumber, color: r.color, positionFen: r.beforeFen, kind,
      prompt: SIDE[r.color] + ' to move (' + r.moveNumber + (r.color === 'w' ? '.' : '...') +
        '). ' + (kind === 'mate-in-one' ? 'Find a checkmate in one move.' : 'Find a move to compare with the engine choice.'),
      solution: {
        san: r.bestSan, uci: r.bestUci, line: r.bestLine, quality: r.quality,
        actualSan: r.san, solutions: exact
      }
    };
    return [{ r, drill }];
  });
  const points = summarizeReview(eligible.map(x => x.r)).turningPoints;
  return points.map(ply => {
    const { r, drill } = eligible.find(x => x.r.ply === ply);
    drill.solution.explanation = explainMove(r);
    return drill;
  });
}

// This is not grading against a new engine search: a legal different move may
// be equal or better. The sole exact grading case is an immediate checkmate.
function assessDrill(drill, input) {
  const bad = { legal: false, match: false, solved: null, status: 'illegal', message: 'Enter a legal move in SAN (Nf3, O-O) or UCI (g1f3).' };
  if (typeof input !== 'string' || input.length > 24) return bad;
  try {
    const board = boardAt(drill?.positionFen);
    if (board.isGameOver() || !['compare', 'mate-in-one'].includes(drill.kind)) return bad;
    const reference = tryMove(boardAt(drill.positionFen), drill.solution?.uci);
    if (!reference || reference.san !== drill.solution?.san) return bad;
    const text = input.trim().replace(/^0-0(-0)?/, s => s.replace(/0/g,'O'));
    const move = tryMove(board, text);
    if (!move) return bad;
    const result = { legal: true, san: move.san, uci: move.lan, match: move.lan === reference.lan, solved: null };
    if (drill.kind === 'mate-in-one') {
      const mate = board.isCheckmate();
      return { ...result, match: mate, solved: mate, status: mate ? 'match' : 'not-mate',
        message: mate ? move.san + ' delivers checkmate.' : move.san + ' is legal but does not deliver checkmate immediately.' };
    }
    return result.match ? { ...result, status:'match', message:move.san + ' matches the recorded engine choice.' } :
      { ...result, status:'alternative', message:move.san + ' is legal. This review did not compare every possible move, so this alternative is not graded.' };
  } catch { return bad; }
}

const fmt = s => !s ? 'unscored' : s.type === 'cp' ? ((s.value > 0 ? '+' : '') + (s.value / 100).toFixed(2)) :
  ((s.value > 0 ? '+' : '-') + 'M' + Math.abs(s.value));
const label = r => r.moveNumber + (r.color === 'w' ? '. ' : '... ') + r.san;

function serializeReview(rows, { format = 'markdown', total, status } = {}) {
  const r = verifiedRows(rows), summary = summarizeReview(r);
  const md = format !== 'text', heading = (level, s) => (md ? '#'.repeat(level) + ' ' : '') + s;
  const lines = [heading(1, 'ChessLens game review'), '',
    'Local post-game study; includes reviewed positions only. Imported names, tags, comments and paths are omitted.'];
  const hasTotal = Number.isInteger(total) && total >= summary.reviewed && total <= LIMIT;
  lines.push('Reviewed: ' + summary.reviewed + (hasTotal ? ' of ' + total : '') + ' half-moves; ' +
    summary.scored + ' scored; ' + summary.unscored + ' unscored.');
  if (status === 'budget') lines.push('Time limit reached. This is a partial report.');
  else if (status === 'canceled') lines.push('Review canceled. This is a partial report.');
  else if (hasTotal && summary.reviewed < total) lines.push('This is a partial report.');
  lines.push('Scores are estimates from the mover perspective; positive is favorable to the mover. Automatic draws proved by the board are exactly 0.00. M means mate (signed); it is not a pawn score.', '');
  for (const side of ['w', 'b']) {
    const count = Object.entries(summary.counts[side]).map(([q,n]) => q.replace(/-/g,' ') + ': ' + n).join(', ');
    lines.push(SIDE[side] + ': ' + (count || 'no reviewed moves'));
  }
  lines.push('', heading(2, 'Turning points'));
  if (!summary.turningPoints.length) lines.push('None identified in these reviewed moves.');
  for (const ply of summary.turningPoints) {
    const row = r.find(x => x.ply === ply), notes = explainMove(row);
    lines.push('', heading(3, label(row) + ' (' + row.quality.replace(/-/g,' ') + ')'), notes.headline,
      ...notes.facts.map(x => '- ' + x), ...notes.details.map(x => '- ' + x));
  }
  lines.push('', heading(2, 'Reviewed moves'));
  for (const row of r) {
    lines.push('- ' + label(row) + ': ' + row.quality.replace(/-/g,' ') +
      (row.quality === 'unscored' ? (row.draw ? '; played draw proved: 0.00' : '') :
        '; played ' + fmt(row.playedScore) + ', engine ' + row.bestSan + ' ' + fmt(row.bestScore)));
    if (row.draw && !summary.turningPoints.includes(row.ply)) lines.push('  Board proof: ' + exactDrawFact(row.draw));
    if (row.bestLine.length && row.bestLine.length > 1) lines.push('  Possible engine line: ' + row.bestLine.join(' '));
  }
  if (!r.length) lines.push('No verified moves to export.');
  return lines.join('\n') + '\n';
}

module.exports = { buildDrills, assessDrill, serializeReview };
