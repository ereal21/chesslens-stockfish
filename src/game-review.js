'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const { Chess } = require('chess.js');
const { validatePosition } = require('./position');
const { MAX_PGN_PLIES } = require('./pgn');
const { createUciSession, enginePath } = require('./engine');

const MODES = Object.freeze({
  quick: Object.freeze({ depth: 9, ms: 150, budget: 90_000 }),
  deep: Object.freeze({ depth: 13, ms: 500, budget: 180_000 })
});
const TOKEN = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

function openSession(root) {
  let executable;
  try { executable = enginePath(root); } catch { throw new Error('Review engine is missing. Run ChessLens setup first.'); }
  const proc = spawn(executable, [], { cwd: path.dirname(executable), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  // Independent of the interactive session: closing/canceling this one can
  // never redirect, stop or leak a result into the user's position analysis.
  return createUciSession(root, proc, { threads: 1, hashMB: 32 });
}

function copyScore(score) {
  if (!score || !['cp','mate'].includes(score.type) || !Number.isSafeInteger(score.value) ||
      score.bound || score.lowerbound || score.upperbound || (score.type === 'mate' && score.value === 0)) return null;
  return { type: score.type, value: score.value };
}

function assessment(best, played, identical) {
  best = copyScore(best); played = copyScore(played);
  if (!best || !played) return { quality: 'unscored', cpLoss: null };
  if (identical) return { quality: 'best', cpLoss: best.type === 'cp' ? 0 : null };
  if (best.type === 'cp' && played.type === 'cp') {
    const cpLoss = best.value - played.value;
    if (cpLoss < 0) return { quality: 'unscored', cpLoss: null };
    return { quality: cpLoss >= 200 ? 'blunder' : cpLoss >= 100 ? 'mistake' : cpLoss >= 50 ? 'inaccuracy' : 'close', cpLoss };
  }
  if (played.type === 'mate' && played.value < 0 && !(best.type === 'mate' && best.value < 0))
    return { quality: 'allowed-mate', cpLoss: null };
  if (best.type === 'mate' && best.value > 0 && played.type === 'cp')
    return { quality: 'missed-mate', cpLoss: null };
  if (best.type === 'mate' && played.type === 'mate' && Math.sign(best.value) === Math.sign(played.value))
    return { quality: 'mate-line', cpLoss: null };
  // E.g. the later restricted test finds a winning mate for the played
  // move but none for the earlier best. The searches disagree; do not grade.
  return { quality: 'unscored', cpLoss: null };
}

function whitePerspective(score, color) {
  return score ? { type: score.type, value: (color === 'w' ? score.value : -score.value) || 0 } : null;
}

function terminalReason(board) {
  return board.isCheckmate() ? 'checkmate' : board.isStalemate() ? 'stalemate'
    : board.isInsufficientMaterial() ? 'insufficient-material' : null;
}

function isAutomaticDraw(reason) {
  return reason === 'stalemate' || reason === 'insufficient-material';
}

function forcedDrawReply(board) {
  // A single legal opponent reply can prove a draw one ply ahead. Do not
  // follow a preferred engine PV or treat optional, claimable draws as forced.
  const replies = board.moves({ verbose:true });
  if (replies.length !== 1) return null;
  const reply = replies[0], reason = terminalReason(new Chess(reply.after));
  return isAutomaticDraw(reason) ? { san:reply.san, reason } : null;
}

function readCandidate(fen, item) {
  if (!item || !TOKEN.test(item.bestmove) || !Number.isInteger(item.depth) || item.depth < 1 ||
      !copyScore(item.score) || !Array.isArray(item.pv) || item.pv[0] !== item.bestmove) return null;
  const board = new Chess(fen), line = [];
  let score = copyScore(item.score), forcedReply = null;
  for (const token of item.pv.slice(0, 10)) {
    if (!TOKEN.test(token)) break;
    try {
      const move = board.move({ from: token.slice(0,2), to: token.slice(2,4), promotion: token[4] });
      if (move.lan !== token) break;
      line.push(move.san);
      const terminal = terminalReason(board);
      if (line.length === 1) {
        forcedReply = terminal ? null : forcedDrawReply(board);
        if (isAutomaticDraw(terminal) || forcedReply) score = { type:'cp', value:0 };
        if (forcedReply) { line.push(forcedReply.san); break; }
      }
      if (terminal) break;
    } catch { break; }
  }
  return line.length ? { uci:item.bestmove, san:line[0], score, depth:item.depth, line, forcedDrawReply:forcedReply } : null;
}

async function evaluate(session, plan, startFen, history, row, terminal, active) {
  const limits = { depth: plan.depth, history, exactRound: true };
  const full = await session.search(startFen, plan.ms, 1, limits);
  if (!active()) return;
  let suggested = readCandidate(row.beforeFen, full.candidates?.[0]);
  let played = null;
  if (suggested) {
    row.bestUci = suggested.uci; row.bestSan = suggested.san; row.bestLine = suggested.line;
    row.bestForcedDrawReply = suggested.forcedDrawReply;
  }
  if (terminal === 'checkmate') {
    // All mates in one are equally optimal, even when UCI breaks a tie
    // differently. This fact needs no numerical engine approximation.
    const score = { type: 'mate', value: 1 };
    Object.assign(row, { bestUci: row.playedUci, bestSan: row.san, bestLine: [row.san],
      bestScore: score, playedScore: { ...score }, bestForcedDrawReply:null, quality: 'best', comparison: 'on-board-checkmate' });
  } else if (suggested) {
    if (suggested.uci === row.playedUci) {
      played = suggested;
    } else {
      const pair = await session.search(startFen, plan.ms, 2, { ...limits, depth: Math.min(plan.depth, suggested.depth), rootMoves: [suggested.uci,row.playedUci] });
      if (!active()) return;
      const candidates = (pair.candidates || []).map(x => readCandidate(row.beforeFen, x)).filter(Boolean);
      const reference = candidates.find(x => x.uci === suggested.uci);
      played = candidates.find(x => x.uci === row.playedUci);
      if (!reference || !played || reference.depth !== played.depth) return;
      row.bestLine = reference.line; row.playedLine = played.line;
      // The unfiltered and restricted probes may disagree even at fixed
      // depth. Don't describe a former favourite as definitively better.
      if (candidates[0].uci !== suggested.uci) {
        row.comparison = 'searches-disagree'; return;
      }
      suggested = reference;
    }
    const identical = suggested.uci === row.playedUci;
    const playedScore = row.playedScore || played.score;
    const bestScore = identical ? playedScore : suggested.score;
    Object.assign(row, { bestScore, playedScore, depth: suggested.depth, bestLine:suggested.line, playedLine:played.line,
      comparison: identical ? 'same-move' : 'same-root-pair', ...assessment(bestScore, playedScore, identical) });
  }
  row.whiteScore = whitePerspective(row.playedScore, row.color);
}

// The caller retains the PGN verified in the main process. Independently
// replay every SAN and compare its stored FEN before accepting it. Histories
// (not just individual FENs) are provided to UCI for repetition awareness.
async function reviewWith(root, game, { mode = 'quick', signal, onProgress } = {}, create = openSession, customPlan) {
  if (!Object.hasOwn(MODES, mode)) throw new Error('Unknown review mode.');
  if (!game || !Array.isArray(game.moves) || !game.moves.length || game.moves.length > MAX_PGN_PLIES ||
      typeof game.startFen !== 'string' || /[\r\n]/.test(game.startFen)) throw new Error('Import one valid PGN before reviewing.');
  const board = validatePosition(game.startFen), startFen = board.fen(), total = game.moves.length;
  const rows = [], history = [], plan = customPlan || MODES[mode];
  const result = () => ({ mode, status, rows, completed:rows.length, total });
  let status = 'complete', session;
  const cancel = () => { if (status === 'complete') status = 'canceled'; session?.close(); };
  if (signal?.aborted) { cancel(); return result(); }
  if (signal) signal.addEventListener('abort',cancel,{once:true});
  const end = Date.now() + plan.budget;
  const expire = () => { if (status === 'complete') status = 'budget'; session?.close(); };
  const timer = setTimeout(expire, plan.budget);
  const active = () => { if (Date.now() >= end && status === 'complete') expire(); return status === 'complete'; };
  try {
    session = create(root);
    for (let i=0; i<total && active(); i++) {
      const recorded=game.moves[i], beforeFen=board.fen(), moveNumber=board.moveNumber();
      let move;
      try { move=board.move(recorded.san, {strict:true}); } catch { throw new Error('Imported move history is invalid.'); }
      const afterFen=board.fen();
      if (afterFen!==recorded.fen || move.color!==recorded.color) throw new Error('Imported move history does not match the game.');
      const terminal = terminalReason(board);
      const forcedReply = terminal ? null : forcedDrawReply(board);
      const playedScore = isAutomaticDraw(terminal) || forcedReply ? { type:'cp',value:0 } : null;
      const row={ply:i+1,moveNumber,color:move.color,san:move.san,playedUci:move.lan,bestUci:null,bestSan:null,
        bestScore:null,playedScore,whiteScore:whitePerspective(playedScore,move.color),cpLoss:null,quality:'unscored',depth:null,
        bestLine:[],playedLine:forcedReply ? [move.san,forcedReply.san] : [move.san],beforeFen,afterFen,comparison:'incomplete',
        terminal,forcedDrawReply:forcedReply,bestForcedDrawReply:null};
      await evaluate(session,plan,startFen,history,row,terminal,active);
      if (!active()) break;
      rows.push(row); history.push(move.lan);
      if (onProgress) onProgress({completed:rows.length,total,row});
    }
  } catch (error) {
    if (status==='complete') throw error;
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', cancel); session?.close();
  }
  return result();
}

const reviewGame = (root, game, options) => reviewWith(root, game, options);
module.exports = { reviewGame, MODES, assessment, whitePerspective, reviewWith };
