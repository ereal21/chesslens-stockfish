const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function enginePath(root) {
  const dir = path.resolve(root, 'engine');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replace(/^\uFEFF/, ''));
  const executable = path.resolve(dir, manifest.executable);
  if (!executable.startsWith(dir + path.sep)) throw new Error('Invalid engine path.');
  return executable;
}

const moveToken = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
function boundedInt(value, fallback, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}
function readInfo(line, count) {
  if (!/^info\s/.test(line) || /^info\s+string\b/.test(line)) return;
  const pvStart = /\s+pv\s+/.exec(line);
  if (!pvStart) return;
  const header = line.slice(0, pvStart.index);
  if (/\b(?:upperbound|lowerbound)\b/.test(header)) return; // not an exact comparison
  const depth = Number(header.match(/\bdepth\s+(\d+)\b/)?.[1]);
  const rank = Number(header.match(/\bmultipv\s+(\d+)\b/)?.[1] || 1);
  const score = header.match(/\bscore\s+(cp|mate)\s+(-?\d+)\b/);
  if (!score || !Number.isSafeInteger(depth) || depth < 1 || rank < 1 || rank > count) return;
  const pv = [];
  for (const token of line.slice(pvStart.index + pvStart[0].length).split(/\s+/)) {
    if (!moveToken.test(token)) break;
    pv.push(token);
  }
  if (!pv.length) return;
  return { rank, entry: { bestmove: pv[0], score: { type: score[1], value: Number(score[2]) }, depth, pv } };
}

function isComplete(set, count) {
  return set.size === count && new Set([...set.values()].map(item => item.bestmove)).size === count;
}
function record(job, rank, entry) {
  let round = job.rounds.get(entry.depth);
  if (!round) {
    round = { current: new Map(), previous: null }; job.rounds.set(entry.depth, round);
  }
  // An engine may repeat a depth as its ranking changes. Never overwrite the
  // only finished comparison with an incomplete revision or duplicate a root.
  if (rank === 1 && round.current.has(1)) {
    if (isComplete(round.current, job.count)) round.previous = round.current;
    round.current = new Map();
  }
  round.current.set(rank, entry);
}

function finish(job, bestmove, ponder) {
  if (!moveToken.test(bestmove)) return { bestmove, candidates: [] };
  const sets = [...job.rounds.entries()].sort(([a],[b]) => b-a)
    .flatMap(([, round]) => [round.current, round.previous].filter(Boolean));
  // Review grades may use only one complete, unbounded, same-depth round;
  // never backfill a missing root from an older or truncated iteration.
  if (job.exactRound) {
    const chosen = sets.find(set => isComplete(set, job.count) && set.get(1)?.bestmove === bestmove);
    const candidates = chosen ? Array.from({ length: job.count }, (_, i) => chosen.get(i + 1)) : [];
    return { bestmove, candidates };
  }
  const matching = sets.filter(set => set.get(1)?.bestmove === bestmove);
  const chosen = matching.find(set => isComplete(set, job.count)) || matching[0];
  const fallback = sets.find(set => isComplete(set, job.count)) || sets.find(set => set.size >= 2);
  const latest = new Map();
  for (const set of sets) for (const item of set.values()) {
    if (!latest.has(item.bestmove) && item.pv.length > 1) latest.set(item.bestmove, item);
  }
  const picked = new Map();
  function add(item) {
    if (!item || picked.has(item.bestmove) || picked.size >= job.count) return;
    // Keep scores at the comparable iteration; use an entire newer PV for
    // this same root if available. Never splice lines from different moves.
    const fresher = latest.get(item.bestmove);
    const line = fresher && (fresher.depth > (item.depth || 0) || item.pv.length < 2) ? fresher : item;
    let pv = line.pv;
    if (item.bestmove === bestmove && pv.length === 1 && moveToken.test(ponder)) pv = [bestmove, ponder];
    picked.set(item.bestmove, { ...item, pv, pvDepth: line.depth || null });
  }
  add(chosen?.get(1) || sets.flatMap(set => [...set.values()]).find(item => item.bestmove === bestmove)
    || { bestmove, pv: [bestmove] });
  for (const set of [chosen, fallback, ...sets]) {
    if (picked.size === job.count) break;
    if (set) for (let rank = 1; rank <= job.count; rank++) add(set.get(rank));
  }
  const candidates = [...picked.values()];
  return { ...candidates[0], candidates };
}

// A session accepts a duplex UCI subprocess. Separating I/O from spawning lets
// the same Windows protocol run in tests, including a split/late readyok.
function createUciSession(root, engine, settings = {}) {
  let buffer = '', stderr = '', closed = false, job = null, readyResolve, readyReject;
  let generation = 0, multiPV = null;
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  ready.catch(() => {});
  const startupTimer = setTimeout(() => fail(new Error('Stockfish startup timed out.')), 15000);
  function send(line) { if (!closed) engine.stdin.write(line + '\n'); }
  function fail(error) {
    if (closed) return;
    closed = true; clearTimeout(startupTimer); readyReject(error);
    if (job) { clearTimeout(job.timer); job.reject(error); job = null; }
    engine.kill();
  }
  engine.on('error', fail); engine.stdin.on('error', fail);
  engine.on('exit', code => fail(new Error('Stockfish stopped (' + code + '). ' + stderr.slice(-180))));
  engine.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-1000); });
  engine.stdout.on('data', chunk => {
    buffer += chunk.toString();
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).trim(); buffer = buffer.slice(end + 1);
      if (line === 'uciok') {
        send('setoption name Threads value ' + boundedInt(settings.threads, Math.max(1, Math.min(8, os.availableParallelism() - 1)), 1, 8));
        send('setoption name Hash value ' + boundedInt(settings.hashMB, 128, 16, 128));
        send('ucinewgame'); send('isready');
      } else if (line === 'readyok') { clearTimeout(startupTimer); readyResolve(); }
      else if (job && /^info\s/.test(line)) {
        const info = readInfo(line, job.count);
        if (info) record(job, info.rank, info.entry);
      } else if (job && /^bestmove\s/.test(line)) {
        const active = job; job = null; clearTimeout(active.timer);
        const [, move, next, reply] = line.split(/\s+/);
        active.resolve(finish(active, move, next === 'ponder' ? reply : undefined));
      }
    }
  });
  send('uci');
  return {
    root, get closed() { return closed; }, ready, close: () => fail(new Error('Engine closed.')),
    stop() {
      generation++;
      if (job && !job.stopping) { job.stopping = true; send('stop'); }
    },
    async search(fen, milliseconds, requestedCount, limits = {}) {
      if (typeof fen !== 'string' || /[\r\n]/.test(fen)) throw new Error('Expected a single-line FEN.');
      const validMoves = (a, max) => Array.isArray(a) && a.length <= max &&
        a.every(m => typeof m === 'string' && moveToken.test(m));
      const { history = [], rootMoves = [], depth, exactRound = false } = limits;
      if (!validMoves(history, 1024) || !validMoves(rootMoves, 12) ||
          new Set(rootMoves).size !== rootMoves.length ||
          (depth !== undefined && (!Number.isInteger(depth) || depth < 1 || depth > 30))) {
        throw new Error('Invalid bounded engine search.');
      }
      const current = generation;
      await ready;
      if (closed) throw new Error('Stockfish is unavailable.');
      if (current !== generation) return { canceled: true, bestmove: '0000', candidates: [] };
      if (job) throw new Error('Analysis is already running.');
      return new Promise((resolve, reject) => {
        const duration = boundedInt(milliseconds, 500, 100, 15000);
        const count = boundedInt(requestedCount, 3, 1, 12);
        job = { resolve, reject, count, exactRound, rounds: new Map(), stopping: false,
          timer: setTimeout(() => fail(new Error('Stockfish search timed out.')), duration + 10000) };
        if (multiPV !== count) { send('setoption name MultiPV value ' + count); multiPV = count; }
        send('position fen ' + fen + (history.length ? ' moves ' + history.join(' ') : ''));
        send('go movetime ' + duration + (depth ? ' depth ' + depth : '') +
          (rootMoves.length ? ' searchmoves ' + rootMoves.join(' ') : ''));
      });
    }
  };
}

// Keep the NNUE network, handshake, search threads and transposition table warm.
let worker;
function getWorker(root) {
  if (!worker || worker.closed || worker.root !== root) {
    if (worker && !worker.closed) worker.close();
    try {
      const executable = enginePath(root);
      const engine = spawn(executable, [], { cwd: path.dirname(executable), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      worker = createUciSession(root, engine);
    } catch { throw new Error('Stockfish is missing. Run setup first.'); }
  }
  return worker;
}
async function warmup(root) { await getWorker(root).ready; }
async function analyse(root, fen, milliseconds = 500, count = 3) { return getWorker(root).search(fen, milliseconds, count); }
function stop() { worker?.stop(); }
function shutdown() { if (worker) worker.close(); worker = null; }
module.exports = { analyse, enginePath, warmup, stop, shutdown, createUciSession };
