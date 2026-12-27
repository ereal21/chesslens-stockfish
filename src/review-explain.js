'use strict';

const { validatePosition } = require('./position');
const { Chess } = require('chess.js');

const SIDE = { w: 'White', b: 'Black' };
const PIECE = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const WEIGHT = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const QUALITIES = new Set(['best', 'close', 'inaccuracy', 'mistake', 'blunder',
  'missed-mate', 'allowed-mate', 'mate-line', 'unscored']);
const opposite = color => color === 'w' ? 'b' : 'w';
const qOf = row => QUALITIES.has(row?.quality) ? row.quality : 'unscored';

// Counts only the pieces on this board. Traditional piece values are an
// illustration of material; never use them to assign Stockfish scores/labels.
function material(board) {
  const values = { w: 0, b: 0 };
  for (const rank of board.board()) for (const piece of rank) {
    if (piece) values[piece.color] += WEIGHT[piece.type];
  }
  return { white: values.w, black: values.b, balance: values.w - values.b };
}

function explainPosition(fen) {
  let board;
  try { board = validatePosition(fen); } catch {
    return { headline: 'Position unavailable', details: ['Enter a valid standard-chess FEN to see position notes.'],
      legalMoves: null, material: null, status: 'invalid' };
  }
  const who = SIDE[board.turn()], other = SIDE[opposite(board.turn())];
  const moves = board.moves(), checked = board.isCheck(), mat = material(board);
  let status = 'active';
  let headline = who + ' to move';
  const details = [];
  if (!moves.length) {
    status = checked ? 'checkmate' : 'stalemate';
    headline = checked ? 'Checkmate: ' + other + ' wins' : 'Stalemate';
    details.push(who + (checked ? ' is in check and has no legal reply.' : ' is not in check but has no legal move.'));
  } else {
    if (checked) { status = 'check'; headline = who + ' to move, in check'; }
    if (board.isInsufficientMaterial()) {
      status = 'insufficient-material';
      details.push('Neither side has sufficient mating material.');
    } else if (board.isDrawByFiftyMoves()) {
      status = 'fifty-move';
      details.push('The FEN clock has reached the 50-move draw-claim threshold.');
    }
    details.push(moves.length === 1 ? 'Only legal move: ' + moves[0] + '.' :
      who + ' has ' + moves.length + ' legal moves' + (checked ? ' to answer the check.' : '.'));
  }
  details.push((mat.balance === 0 ? 'Material is level' : (mat.balance > 0 ? 'White' : 'Black') +
    ' leads by ' + Math.abs(mat.balance) + ' material point' + (Math.abs(mat.balance) === 1 ? '' : 's')) +
    ' (pawn = 1, knight/bishop = 3, rook = 5, queen = 9). This is a material count, not an engine evaluation.');
  return { headline, details, status, legalMoves: moves.length, material: mat };
}

function safeMove(board, token) {
  if (typeof token !== 'string' || token.length > 10) return null;
  try {
    if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(token)) {
      return board.move({ from: token.slice(0, 2), to: token.slice(2, 4), promotion: token[4] });
    }
    if (!/^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/.test(token)) return null;
    return board.move(token, { strict: true });
  } catch { return null; }
}

const uci = m => m.from + m.to + (m.promotion || '');
function legalLine(before, tokens, expectedFirst) {
  if (!Array.isArray(tokens) || tokens.length === 0 || !expectedFirst) return null;
  const board = validatePosition(before), played = [], labels = [];
  for (let i = 0; i < Math.min(tokens.length, 3); i++) {
    const n = board.moveNumber(), color = board.turn(), m = safeMove(board, tokens[i]);
    if (!m || (i === 0 && uci(m) !== uci(expectedFirst))) return null;
    played.push(m);
    labels.push((color === 'w' ? n + '. ' : i === 0 ? n + '... ' : '') + m.san);
  }
  return { text: labels.join(' '), moves: played };
}

// The existence of a single forced reply is not enough to prove a draw.
// Replay it and require an automatic ending independent of search horizon.
// Deliberately exclude claimable draws and repetition history not in the FEN.
function exactDraw(board) {
  const reason = b => b.isCheckmate() ? null : b.isStalemate() ? 'stalemate' :
    b.isInsufficientMaterial() ? 'insufficient-material' : null;
  if (board.isCheckmate()) return null;
  const immediate = reason(board);
  if (immediate) return { reason: immediate, san: null };
  const replies = board.moves({ verbose:true });
  if (replies.length !== 1) return null;
  const reply = replies[0], ending = reason(new Chess(reply.after));
  const capture = reply.captured ? 'captures the ' + PIECE[reply.captured] + ' on ' +
    (reply.isEnPassant() ? reply.to[0] + reply.from[1] : reply.to) + ', and ' : '';
  return ending ? { reason: ending, san: reply.san, capture } : null;
}

function exactDrawFact(draw) {
  if (!draw) return null;
  const ending = draw.reason === 'stalemate' ? 'stalemate' : 'insufficient material for checkmate';
  return draw.san ? draw.san + ' is the only legal reply' + (draw.capture ? ', ' + draw.capture : ' and ') +
    'leads to ' + ending + ': a forced draw proved by the board.' :
    'The move results in ' + ending + ': an automatic draw proved by the board.';
}

function describePlayed(before, board, move, draw) {
  const who = SIDE[move.color], other = SIDE[opposite(move.color)], facts = [];
  let headline;
  if (move.isKingsideCastle() || move.isQueensideCastle()) {
    const short = move.isKingsideCastle(), rank = move.from[1];
    headline = who + ' castled ' + (short ? 'kingside.' : 'queenside.');
    facts.push('The king moved from ' + move.from + ' to ' + move.to + ', and the rook moved from ' +
      (short ? 'h' : 'a') + rank + ' to ' + (short ? 'f' : 'd') + rank + '.');
  } else if (move.isEnPassant()) {
    headline = who + ' captured en passant on ' + move.to + '.';
    facts.push('The pawn moved from ' + move.from + ' to ' + move.to + '; the captured pawn was on ' +
      move.to[0] + move.from[1] + ', not on the destination square.');
  } else {
    headline = who + (move.captured ? ' captured a ' + PIECE[move.captured] + ' on ' + move.to +
      ' with the ' + PIECE[move.piece] + ' from ' + move.from : ' moved the ' + PIECE[move.piece] +
      ' from ' + move.from + ' to ' + move.to) + '.';
  }
  if (move.promotion) facts.push('The pawn promoted to a ' + PIECE[move.promotion] + ' on ' + move.to + '.');
  const isCheck = board.isCheck();
  if (draw) facts.push((isCheck ? 'Check. ' : '') + exactDrawFact(draw));
  else if (isCheck) {
    const replies = board.moves();
    if (!replies.length) facts.push('Checkmate. ' + other + ' is in check with no legal reply.');
    else if (replies.length === 1) facts.push('Check. ' + replies[0] + ' is the only legal reply.');
    else facts.push('Check. ' + other + ' has ' + replies.length + ' legal replies.');
  } else if (board.isStalemate()) facts.push('Stalemate. ' + other + ' has no legal move and is not in check.');
  else if (board.isInsufficientMaterial()) facts.push('There is insufficient material for checkmate.');
  // A geometric attack is NOT a prediction of winning a piece. Only describe
  // new attacks by the moved piece on enemy non-pawns that were not already
  // attacked by that same piece on the same square before the move.
  const targets = [];
  for (const rank of board.board()) for (const piece of rank) {
    if (!piece || piece.color === move.color || !['q','r','b','n'].includes(piece.type)) continue;
    if (board.attackers(piece.square, move.color).includes(move.to) &&
        !before.attackers(piece.square, move.color).includes(move.from)) targets.push(piece);
  }
  targets.sort((a,b) => WEIGHT[b.type] - WEIGHT[a.type] || a.square.localeCompare(b.square));
  if (targets.length && !board.isCheckmate() && !board.isStalemate()) {
    const first = targets.slice(0, 2).map(p => 'the ' + PIECE[p.type] + ' on ' + p.square);
    facts.push('From ' + move.to + ', the ' + PIECE[move.promotion || move.piece] + ' now attacks ' +
      first.join(' and ') + '. That does not guarantee a safe capture.');
  }
  return { headline, facts };
}

function explainMove(row) {
  const fallback = { headline: 'Move notes unavailable', facts: [], details: ['The recorded move and position could not be verified.'] };
  let before, board, move;
  try {
    before = validatePosition(row.beforeFen);
    board = validatePosition(row.beforeFen);
    move = safeMove(board, row.playedUci || row.san);
    if (!move || (row.san && move.san !== row.san) || (row.color && move.color !== row.color) ||
      (row.afterFen && board.fen() !== validatePosition(row.afterFen).fen())) return fallback;
  } catch { return fallback; }
  const draw = exactDraw(board);
  const { headline, facts } = describePlayed(before, board, move, draw), details = [];
  const quality = qOf(row);
  const best = safeMove(validatePosition(row.beforeFen), row.bestUci || row.bestSan);
  const who = SIDE[move.color], other = SIDE[opposite(move.color)];
  const subject = best ? best.san : null;
  const depth = Number.isSafeInteger(row.depth) && row.depth > 0 ? ' at depth ' + row.depth : '';
  const bestMate = row.bestScore?.type === 'mate' && Number.isInteger(row.bestScore.value);
  const playedMate = row.playedScore?.type === 'mate' && Number.isInteger(row.playedScore.value);
  if (quality === 'unscored') {
    details.push('No comparable engine score was available for this move. The board facts above do not grade it.');
  } else if (best && uci(best) === uci(move)) {
    details.push("The recorded move matches Stockfish's first choice" + depth + '.');
  } else if (subject && quality === 'missed-mate' && bestMate && row.bestScore.value > 0) {
    details.push('Stockfish found a forced mate for ' + who + ' beginning with ' + subject + depth +
      (draw ? ', but the recorded move instead leads to the draw proved above.' :
        ', but did not find a forced mate for ' + who + ' after the recorded move in this search.'));
  } else if (subject && quality === 'allowed-mate' && playedMate && row.playedScore.value < 0) {
    details.push('After ' + move.san + ', Stockfish found a forced mate for ' + other + depth +
      '; it did not report that mate against ' + subject + ' in the comparison.');
  } else if (subject && Number.isFinite(row.cpLoss) && row.cpLoss >= 0 &&
             row.bestScore?.type === 'cp' && row.playedScore?.type === 'cp') {
    details.push("Stockfish's estimate" + depth + ' favored ' + subject + ' over ' + move.san + ' by ' +
      (row.cpLoss / 100).toFixed(2) + ' pawn units for ' + who + '. This is an evaluation gap, not material lost.');
    if (row.cpLoss === 0) details[details.length - 1] = 'The comparison found no measurable evaluation loss for ' +
      move.san + ' relative to ' + subject + depth + '.';
  } else if (bestMate || playedMate) {
    details.push('The engine comparison involves a mate score' + depth + '; mate scores are not converted into centipawns.');
  }
  const bestIsDifferent = best && uci(best) !== uci(move);
  // A concrete line is more instructive than a label. Mention an immediate
  // tactical reply only when the engine supplied it and chess.js replayed it.
  if (bestIsDifferent && quality !== 'unscored') {
    const playedLine = legalLine(row.beforeFen, row.playedLine, move);
    const reply = playedLine?.moves[1];
    if (reply && !draw && (reply.captured || reply.promotion || /[+#]$/.test(reply.san))) {
      const events = [];
      if (reply.captured) events.push('captures the ' + PIECE[reply.captured] + ' on ' +
        (reply.isEnPassant() ? reply.to[0] + reply.from[1] : reply.to));
      if (reply.promotion) events.push('promotes to a ' + PIECE[reply.promotion]);
      if (reply.san.endsWith('#')) events.push('delivers checkmate');
      else if (reply.san.endsWith('+')) events.push('gives check');
      details.push('A possible reply to ' + move.san + ' is ' + reply.san + ', which ' +
        events.join(' and ') + '. This is an engine line, not necessarily what was played.');
    }
  }
  const line = legalLine(row.beforeFen, bestIsDifferent ? row.bestLine : row.playedLine, bestIsDifferent ? best : move);
  if (line && line.moves.length >= 2 && quality !== 'unscored') {
    details.push((bestIsDifferent ? 'One possible alternative: ' : 'One possible continuation: ') + line.text + '.');
  }
  return { headline, facts, details };
}

function summarizeReview(rows) {
  const counts = { w: {}, b: {} }, seen = new Set(), candidates = [];
  let unscored = 0;
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || (r.color !== 'w' && r.color !== 'b') || !Number.isInteger(r.ply) || r.ply < 1 || seen.has(r.ply)) continue;
    seen.add(r.ply);
    const q = qOf(r); counts[r.color][q] = (counts[r.color][q] || 0) + 1;
    if (q === 'unscored') unscored++;
    // Mate swings are separate categorical findings. Do not rank mate
    // distances as centipawns. Within that group retain game order.
    if (q === 'allowed-mate' || q === 'missed-mate') candidates.push({ ply: r.ply, mate: 1, cp: 0 });
    else if (['inaccuracy','mistake','blunder'].includes(q) && Number.isFinite(r.cpLoss) && r.cpLoss > 0)
      candidates.push({ ply: r.ply, mate: 0, cp: r.cpLoss });
  }
  candidates.sort((a,b) => b.mate - a.mate || b.cp - a.cp || a.ply - b.ply);
  return { counts, reviewed: seen.size, scored: seen.size - unscored, unscored,
    turningPoints: candidates.slice(0, 3).map(c => c.ply) };
}

module.exports = { explainMove, explainPosition, summarizeReview, exactDraw, exactDrawFact };
