const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

function enginePath(root) {
  const dir = path.join(root, 'engine');
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const executable = path.resolve(dir, manifest.executable);
  if (!executable.startsWith(dir + path.sep)) throw new Error('Invalid engine path.');
  return executable;
}

// Keep one UCI process alive so network loading, handshake and hash setup happen once.
let worker;
function createWorker(root) {
  const executable = enginePath(root);
  const engine = spawn(executable, [], { cwd: path.dirname(executable), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '', stderr = '', closed = false, job = null, readyResolve, readyReject;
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
  engine.on('exit', code => fail(new Error(`Stockfish stopped (${code}). ${stderr.slice(-180)}`)));
  engine.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-1000); });
  engine.stdout.on('data', chunk => {
    buffer += chunk.toString();
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).trim(); buffer = buffer.slice(end + 1);
      if (line === 'uciok') {
        send(`setoption name Threads value ${Math.max(1, Math.min(8, os.availableParallelism() - 1))}`);
        send('setoption name Hash value 128');
        send('ucinewgame'); send('isready');
      } else if (line === 'readyok') { clearTimeout(startupTimer); readyResolve(); }
      else if (job && line.startsWith('info ') && /\bpv\s/.test(line)) {
        const score = line.match(/\bscore (cp|mate) (-?\d+)/), depth = line.match(/\bdepth (\d+)/);
        const rank = Number(line.match(/\bmultipv (\d+)/)?.[1] || 1);
        if (!score || !depth || /\b(?:lowerbound|upperbound)\b/.test(line)) continue;
        const pv = line.split(' pv ')[1]?.trim().split(/\s+/) || [];
        if (!pv.length) continue;
        const d = Number(depth[1]);
        if (!job.depths.has(d)) job.depths.set(d, new Map());
        job.depths.get(d).set(rank, { depth: d, score: { type: score[1], value: Number(score[2]) }, pv, bestmove: pv[0] });
      } else if (job && line.startsWith('bestmove ')) {
        const active = job; job = null; clearTimeout(active.timer);
        const bestmove = line.split(/\s+/)[1];
        const sets = [...active.depths.entries()].sort((a,b) => b[0]-a[0]).map(([,m])=>m);
        // Prefer a complete, comparable iteration with the actual final best move.
        const matching = sets.filter(m => m.get(1)?.bestmove === bestmove);
        // A partial iteration may repeat a move under two ranks. Count distinct
        // moves so a complete earlier iteration remains available in that case.
        const complete = m => new Set([...m.values()].map(item => item.bestmove)).size >= active.count;
        const chosen = matching.find(complete) || matching[0];
        // A short search can end partway through an iteration. Retain the latest
        // complete iteration's alternatives even if the final best move changed.
        const fallback = sets.find(complete) || sets.find(m => m.size >= 2);
        const best = chosen?.get(1) || sets.flatMap(m => [...m.values()]).find(m => m.bestmove === bestmove) || { bestmove };
        const candidates = [best];
        for (const set of [chosen, fallback, ...sets]) {
          if (candidates.length === active.count) break;
          if (!set) continue;
          for (const [, candidate] of [...set.entries()].sort((a,b)=>a[0]-b[0])) {
            if (candidates.length < active.count && !candidates.some(m => m.bestmove === candidate.bestmove)) candidates.push(candidate);
          }
        }
        active.resolve({ ...(candidates[0] || {}), bestmove, candidates });
      }
    }
  });
  send('uci');
  return { root, get closed() { return closed; }, ready, close: () => fail(new Error('Engine closed.')),
    stop() { if (job) send('stop'); },
    async search(fen, milliseconds, count) {
      await ready;
      if (closed) throw new Error('Stockfish is unavailable.');
      if (job) throw new Error('Analysis is already running.');
      return new Promise((resolve, reject) => {
        const duration = Math.max(100, Math.min(15000, Number(milliseconds) || 500));
        job = { resolve, reject, count, depths: new Map(), timer: setTimeout(() => fail(new Error('Stockfish search timed out.')), duration + 10000) };
        send(`setoption name MultiPV value ${count}`);
        send(`position fen ${fen}`); send(`go movetime ${duration}`);
      });
    } };
}
function getWorker(root) {
  if (!worker || worker.closed || worker.root !== root) {
    if (worker && !worker.closed) worker.close();
    try { worker = createWorker(root); } catch { throw new Error('Stockfish is missing. Run setup first.'); }
  }
  return worker;
}
async function warmup(root) { await getWorker(root).ready; }
async function analyse(root, fen, milliseconds = 500, count = 3) { return getWorker(root).search(fen, milliseconds, count); }
function stop() { worker?.stop(); }
function shutdown() { if (worker) worker.close(); worker = null; }
module.exports = { analyse, enginePath, warmup, stop, shutdown };
