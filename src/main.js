const { app, BrowserWindow, desktopCapturer, ipcMain, screen, Menu, session } = require('electron');
const path = require('node:path');
const { analyse, warmup, stop, shutdown } = require('./engine');
const { resolvePosition, validatePosition, describeAnalysis } = require('./position');
const root = path.resolve(__dirname, '..');
let window, capturing = false, watchBounds, watchRegion;
let quitting = false, revision = 0, activeAnalysis = null, pending = Promise.resolve();
const analysisCache = new Map();

if (process.env.CHESS_CAPTURE_TEST_DATA) app.setPath('userData', process.env.CHESS_CAPTURE_TEST_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus(); } });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback) =>
      callback(!!watchRegion && permission === 'display-capture' && contents === window?.webContents));
    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      const target = watchRegion;
      if (!target || request.frame !== window?.webContents.mainFrame || request.audioRequested) return callback(null);
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
        const source = sourceForDisplay(sources, target.displayId, screen.getAllDisplays().length);
        callback(source && target === watchRegion ? { video: source } : null);
      } catch { callback(null); }
    });
    window = new BrowserWindow({
      width: 980, height: 780, minWidth: 330, minHeight: 520,
      title: 'Chess Capture', backgroundColor: '#111714', show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.loadFile(path.join(__dirname, 'index.html'));
    window.once('ready-to-show', () => { if (!(process.env.CHESS_CAPTURE_TEST_DATA && process.env.CHESS_CAPTURE_TEST_HIDDEN === '1')) window.show(); warmup(root).catch(() => {}); });
  });
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { quitting = true; abortReport(); clearReportWork(); shutdown(); });

function handle(name, fn) {
  ipcMain.handle(name, async (event, ...args) => {
    if (event.sender !== window?.webContents) return { ok: false, error: 'Unknown window.' };
    try { return { ok: true, value: await fn(...args) }; }
    catch (error) { return { ok: false, error: error.message || String(error) }; }
  });
}

handle('displays', () => screen.getAllDisplays().map((d, i) => ({
  id: String(d.id), name: d.label || `Display ${i + 1}`, width: d.size.width, height: d.size.height,
  primary: d.id === screen.getPrimaryDisplay().id
})));

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function sourceForDisplay(sources, id, displayCount) {
  // Some Windows drivers omit display_id. Never guess which of two screens was selected.
  return sources.find(source => source.display_id === String(id)) ||
    (displayCount === 1 && sources.length === 1 && !sources[0].display_id ? sources[0] : null);
}

function paddedCrop(region, displayId, width, height) {
  if (!region || region.displayId !== displayId || region.frameWidth !== width || region.frameHeight !== height ||
      !['x','y','width','height'].every(k => Number.isFinite(region[k])) ||
      region.width < 160 || region.height < 160 || region.x < 0 || region.y < 0 ||
      region.x + region.width > width + 1 || region.y + region.height > height + 1) return null;
  const pad = Math.ceil(Math.max(region.width, region.height) * 0.12) + 3;
  const x = Math.max(0, Math.floor(region.x) - pad), y = Math.max(0, Math.floor(region.y) - pad);
  return { x, y, width: Math.min(width, Math.ceil(region.x + region.width) + pad) - x,
    height: Math.min(height, Math.ceil(region.y + region.height) + pad) - y };
}

function encodeFrame(thumbnail, region, displayId) {
  const size = thumbnail.getSize();
  const crop = paddedCrop(region, displayId, size.width, size.height);
  // PNG dimensions are pixel units; NativeImage crops can use DIPs on scaled monitors.
  // Never send cropped bytes with full-frame offsets unless both spaces really agree.
  if (crop && thumbnail.getScaleFactors().every(scale => scale === 1)) {
    try {
      const png = thumbnail.crop(crop).toPNG();
      if (png.length >= 24 && png.readUInt32BE(16) === crop.width && png.readUInt32BE(20) === crop.height) {
        return { dataUrl: 'data:image/png;base64,' + png.toString('base64'), ...size, offsetX: crop.x, offsetY: crop.y, displayId };
      }
    } catch { /* A rejected native crop can still be recovered from this same full frame. */ }
  }
  const png = thumbnail.toPNG();
  if (png.length < 24) throw new Error('Empty screen image. Try Capture again.');
  return { dataUrl: 'data:image/png;base64,' + png.toString('base64'), width: png.readUInt32BE(16),
    height: png.readUInt32BE(20), offsetX: 0, offsetY: 0, displayId };
}

function boardBounds(region) {
  const display = screen.getAllDisplays().find(d => String(d.id) === region.displayId);
  if (!display) throw new Error('Display disconnected. Select a screen and capture again.');
  if (!Number.isSafeInteger(region.frameWidth) || !Number.isSafeInteger(region.frameHeight) ||
      !paddedCrop(region, String(display.id), region.frameWidth, region.frameHeight)) {
    throw new Error('The saved board area is invalid. Choose Change area and select all 64 squares.');
  }
  const d = display.bounds, sx = d.width / region.frameWidth, sy = d.height / region.frameHeight;
  return { x: d.x + region.x * sx, y: d.y + region.y * sy, width: region.width * sx, height: region.height * sy };
}

handle('watch', region => {
  if (!region) {
    watchRegion = null;
    if (watchBounds) {
      window.setBounds(watchBounds.original);
      if (watchBounds.maximized) window.maximize();
      watchBounds = null;
    }
    return;
  }
  const board = boardBounds(region);
  if (overlaps(window.getBounds(), board)) {
    const area = screen.getDisplayMatching(window.getBounds()).workArea;
    const left = Math.floor(board.x - area.x - 12);
    const right = Math.floor(area.x + area.width - board.x - board.width - 12);
    const width = Math.min(960, window.getBounds().width, Math.max(left, right));
    if (width < 330) throw new Error('Make room beside the board or move Chess Capture to another screen, then start Live again.');
    watchBounds = { original: window.getNormalBounds(), maximized: window.isMaximized() };
    if (watchBounds.maximized) window.unmaximize();
    const height = Math.min(area.height, width < 720 ? 1070 : 810);
    window.setBounds({ x: left > right ? area.x : area.x + area.width - width,
      y: area.y + Math.floor((area.height - height) / 2), width, height });
  }
  watchRegion = region;
});
handle('pin', enabled => window.setAlwaysOnTop(!!enabled));
handle('capture', async (displayId, region, live = false) => {
  if (capturing) throw new Error('A capture is already in progress.');
  const displays = screen.getAllDisplays();
  const display = displays.find(d => String(d.id) === String(displayId));
  if (!display) throw new Error('That display is no longer connected. Restart the app to refresh displays.');
  if (live && (!watchRegion || !region || watchRegion.displayId !== displayId)) throw new Error('Live capture stopped.');
  const captureWindow = window;
  const id = String(display.id), width = Math.ceil(display.size.width * display.scaleFactor),
    height = Math.ceil(display.size.height * display.scaleFactor);
  const target = paddedCrop(region, id, width, height);
  const covered = target ? boardBounds({ ...region, ...target }) : display.bounds;
  const hide = !live && captureWindow.isVisible() && !captureWindow.isMinimized() && overlaps(captureWindow.getBounds(), covered);
  const wasFocused = hide && captureWindow.isFocused();
  if (live && !window.isMinimized() && overlaps(window.getBounds(), boardBounds(region))) {
    throw new Error('Move Chess Capture away from the board to resume.');
  }
  capturing = true;
  let hidden = false;
  try {
    // Do not hide the window if it is already entirely off the captured screen.
    if (hide) { captureWindow.hide(); hidden = true; await new Promise(resolve => setTimeout(resolve, 150)); }
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height } });
    const thumbnail = sourceForDisplay(sources, id, displays.length)?.thumbnail;
    if (!thumbnail || thumbnail.isEmpty()) throw new Error('Could not capture this screen. Check Windows screen-capture permissions.');
    return encodeFrame(thumbnail, region, id);
  } finally {
    capturing = false;
    if (hidden && !quitting && !captureWindow.isDestroyed()) {
      if (wasFocused) { captureWindow.show(); captureWindow.focus(); } else captureWindow.showInactive();
    }
  }
});

// Parse bounded local text off the main thread; never read paths from renderer IPC.
let studySequence = 0, pendingStudy = null, activeStudy = null, reviewJob = null;
function abortReport() { reviewJob?.controller.abort(); }
handle('activate-study', id => {
  if (!pendingStudy || pendingStudy.id !== id) throw new Error('Import the PGN again before reviewing.');
  abortReport(); clearReportWork(); activeStudy = pendingStudy; pendingStudy = null;
  return true;
});
handle('close-study', id => {
  if (activeStudy && activeStudy.id === id) { abortReport(); clearReportWork(); activeStudy = null; }
});
handle('cancel-game-review', key => {
  if (key?.id === reviewJob?.id && key?.run === reviewJob?.run) abortReport();
});
function getReview(id) {
  if (!activeStudy || activeStudy.id!==id || !activeStudy.report?.rows?.length || watchRegion) throw new Error('Review an imported game first.');
  return activeStudy.report;
}
function reviewAsset(report, key) {
  if(Object.hasOwn(report,key))return Promise.resolve(report[key]);
  report.builds ||= new Map();
  if(report.builds.has(key))return report.builds.get(key).promise;
  // A 1,024-ply report can require thousands of legal-move validations.
  // Never do that work synchronously on the Electron main thread.
  const { Worker }=require('node:worker_threads');
  const worker=new Worker(path.join(__dirname,'review-tools-worker.js'),{
    workerData:{key,rows:report.rows,total:report.total,status:report.status}
  });
  const promise=new Promise((resolve,reject)=>{
    const deadline=setTimeout(()=>worker.terminate().catch(()=>{}),60_000);
    const cleanup=()=>{clearTimeout(deadline);report.builds.delete(key);};
    let received=false;
    worker.once('message',result=>{received=true;cleanup();
      if(activeStudy?.report!==report)reject(new Error('This review was closed.'));
      else if(!result.ok)reject(new Error('Could not prepare study notes. Try a shorter game.'));
      else{report[key]=result.value;resolve(result.value);}
    });
    worker.once('error',()=>{cleanup();reject(new Error('Unable to prepare study notes.'));});
    worker.once('exit',()=>{if(!received){cleanup();reject(new Error('Study preparation ended.'));}});
  });
  report.builds.set(key,{worker,promise});return promise;
}
function clearReportWork() {
  for(const entry of activeStudy?.report?.builds?.values()||[])entry.worker.terminate().catch(()=>{});
}
handle('practice-positions', async id => {
  const values=await reviewAsset(getReview(id),'drills');
  return values.map(({ply,positionFen,prompt,color,moveNumber})=>({ply,positionFen,prompt,color,moveNumber}));
});
handle('practice-response', req => {
  const report=getReview(req?.id), drill=report.drills?.find(d=>d.ply===req?.ply);
  if(!drill)throw new Error('Choose a practice position from this report.');
  if(req.action==='reveal')return drill.solution;
  if(req.action!=='check' || typeof req.input!=='string' || req.input.length>24)throw new Error('Enter one move in SAN or coordinate notation.');
  return require('./review-practice').assessDrill(drill,req.input.trim());
});
function getReportText(id) {
  return reviewAsset(getReview(id),'markdown');
}
handle('report-text', id => getReportText(id));
handle('copy-report', async id => { require('electron').clipboard.writeText(await getReportText(id)); return true; });
handle('save-report', async id => {
  const text=await getReportText(id);
  const choice=await require('electron').dialog.showSaveDialog(window,{title:'Save local game report',defaultPath:'ChessLens-game-report.md',
    filters:[{name:'Markdown report',extensions:['md']}]});
  if(choice.canceled || !choice.filePath)return false;
  await require('node:fs/promises').writeFile(choice.filePath,text,'utf8');
  return true;
});
handle('review-game', async key => {
  if (!activeStudy || key?.id !== activeStudy.id || !Number.isSafeInteger(key?.run) ||
      !['quick','deep'].includes(key?.mode) || watchRegion) throw new Error('Open an offline PGN study to run a game review.');
  if (reviewJob && !reviewJob.controller.signal.aborted) throw new Error('A game review is already running.');
  const { reviewGame } = require('./game-review');
  const { summarizeReview, explainMove } = require('./review-explain');
  const { id, run, mode } = key, controller = new AbortController(), job = {id,run,controller};
  const game = activeStudy.game; clearReportWork(); activeStudy.report = null;
  reviewJob = job;
  try {
    const report = await reviewGame(root, game, { mode, signal:controller.signal, onProgress: p => {
      if (reviewJob !== job || activeStudy?.id !== id || !window || window.isDestroyed()) return;
      const row = p.row ? {...p.row, explanation:explainMove(p.row)} : null;
      window.webContents.send('game-review-progress',{id,run,completed:p.completed,total:p.total,row});
    }});
    if (activeStudy?.id===id && reviewJob===job) activeStudy.report=report;
    return { status:report.status, completed:report.completed, total:report.total, summary:summarizeReview(report.rows) };
  } finally { if (reviewJob === job) reviewJob = null; }
});
let parsingGame = false;
handle('import-pgn', async text => {
  const { MAX_PGN_BYTES } = require('./pgn');
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_PGN_BYTES) throw new Error('Choose a PGN of 256 KiB or less.');
  if (parsingGame) throw new Error('Another PGN is being read. Try again in a moment.');
  parsingGame = true;
  try {
    const game = await new Promise((resolve, reject) => {
      const { Worker } = require('node:worker_threads');
      const worker = new Worker(path.join(__dirname, 'pgn-worker.js'), { workerData:text });
      const timer = setTimeout(() => { reject(new Error('PGN took too long to read. Try a shorter main line.')); worker.terminate().catch(()=>{}); }, 15000);
      worker.once('message', msg => { clearTimeout(timer); if (msg.ok) resolve(msg.value); else reject(new Error(msg.error)); });
      worker.once('error', () => { clearTimeout(timer); reject(new Error('PGN could not be read.')); });
      worker.once('exit', () => { clearTimeout(timer); reject(new Error('PGN reader stopped before finishing.')); });
    });
    const id = ++studySequence;
    pendingStudy = {id,game};
    return {...game, studyId:id};
  } finally { parsingGame = false; }
});
handle('position', payload => resolvePosition(payload));
handle('load-fen', fen => {
  if (typeof fen !== 'string' || fen.length > 200) throw new Error('Paste a valid FEN position.');
  const board = validatePosition(fen.trim());
  const squares = {};
  for (const row of board.board()) for (const p of row) if (p) squares[p.square] = p.color + p.type;
  return { fen: board.fen(), squares, turn: board.turn(), notes:require('./review-explain').explainPosition(board.fen()) };
});
handle('cancel', () => {
  revision++;
  if (activeAnalysis) { activeAnalysis = null; stop(); }
});

handle('analyse', payload => {
  const fen = payload?.fen;
  if (typeof fen !== 'string' || fen.length > 200 || /[\r\n]/.test(fen)) throw new Error('Invalid position.');
  const rawTime = Number(payload.milliseconds);
  const milliseconds = Number.isFinite(rawTime) ? Math.min(15000, Math.max(100, Math.round(rawTime))) : 500;
  const count = [3,6,8,12].includes(payload.count) ? payload.count : 6;
  const key = JSON.stringify([fen, milliseconds, count]);
  if (activeAnalysis?.key === key) return activeAnalysis.promise; // identical in-flight UI requests share one search
  const request = ++revision;
  if (activeAnalysis) { activeAnalysis = null; stop(); }
  if (analysisCache.has(key)) {
    const hit = analysisCache.get(key);
    analysisCache.delete(key); analysisCache.set(key, hit); // refresh LRU, not search depth or score
    return hit;
  }
  const run = pending.then(() => runAnalysis(fen, milliseconds, count, key, request));
  const job = activeAnalysis = { key, promise: run };
  const settled = () => { if (activeAnalysis === job) activeAnalysis = null; };
  pending = run.then(settled, settled); // serialize UCI even if the previous job failed
  return run;
});

async function runAnalysis(fen, milliseconds, requestedCount, key, request) {
  if (request !== revision) return { canceled: true };
  const board = validatePosition(fen);
  const count = Math.min(requestedCount, board.moves().length);
  if (!count) return describeAnalysis(fen, { bestmove: '(none)' });
  if (board.isInsufficientMaterial()) return { terminal: true, title: 'Draw - insufficient material', fen };

  async function search(budget) {
    try {
      const raw = await analyse(root, fen, budget, count);
      if (request !== revision || raw.canceled) return { canceled: true };
      // We just verified there are legal moves: an empty engine response is not a game ending.
      if (!raw.bestmove || ['0000', '(none)'].includes(raw.bestmove)) return null;
      return describeAnalysis(fen, raw);
    } catch (error) {
      if (request !== revision) return { canceled: true };
      throw error;
    }
  }
  let result = await search(milliseconds);
  if (result?.canceled) return result;
  // Do not double a long search or make a 100 ms result wait for a 750 ms rerun.
  // Return useful partial rankings immediately. Recover once when nothing was evaluated.
  if (!result || (!result.score && result.candidates.length <= 1)) {
    const retry = await search(Math.min(500, Math.max(150, milliseconds)));
    if (retry?.canceled) return retry;
    if (retry && (!result || retry.score || retry.candidates.length > result.candidates.length)) result = retry;
  }
  if (!result) throw new Error('Stockfish returned no move for this position. Try Analyze board again.');
  if (result.score && result.candidates.length >= count) {
    if (analysisCache.size >= 64) analysisCache.delete(analysisCache.keys().next().value);
    analysisCache.set(key, result);
  }
  return result;
}
