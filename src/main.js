const { app, BrowserWindow, desktopCapturer, ipcMain, screen, Menu, session } = require('electron');
const path = require('node:path');
const { analyse, warmup, stop, shutdown } = require('./engine');
const { resolvePosition, validatePosition, describeAnalysis } = require('./position');
const root = path.resolve(__dirname, '..');
let window, capturing = false, watchBounds, watchRegion;
let revision = 0, pending = Promise.resolve();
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
        const source = sources.find(s => s.display_id === target.displayId);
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
    window.once('ready-to-show', () => { window.show(); warmup(root).catch(() => {}); });
  });
}
app.on('window-all-closed', () => app.quit());
app.on('before-quit', shutdown);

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

function boardBounds(region) {
  const display = screen.getAllDisplays().find(d => String(d.id) === region.displayId);
  if (!display) throw new Error('Display disconnected. Select a screen and capture again.');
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
  const hide = !live && overlaps(window.getBounds(), display.bounds);
  if (live && !window.isMinimized() && overlaps(window.getBounds(), boardBounds(region))) {
    throw new Error('Move Chess Capture away from the board to resume.');
  }
  capturing = true;
  try {
    // Do not hide the window if it is already entirely off the captured screen.
    if (hide) { window.hide(); await new Promise(resolve => setTimeout(resolve, 150)); }
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: {
      width: Math.max(...displays.map(d => Math.ceil(d.size.width * d.scaleFactor))),
      height: Math.max(...displays.map(d => Math.ceil(d.size.height * d.scaleFactor)))
    } });
    const source = sources.find(s => s.display_id === String(display.id));
    if (!source || source.thumbnail.isEmpty()) throw new Error('Could not capture this screen. Check Windows screen-capture permissions.');
    // Crop before encoding/IPC when the saved rectangle still matches this display.
    const { width, height } = source.thumbnail.getSize();
    let image = source.thumbnail, offsetX = 0, offsetY = 0;
    if (region && region.displayId === String(display.id) && region.frameWidth === width && region.frameHeight === height &&
        ['x','y','width','height'].every(k => Number.isFinite(region[k])) && region.width >= 160 && region.height >= 160 &&
        region.x >= 0 && region.y >= 0 && region.x + region.width <= width + 1 && region.y + region.height <= height + 1) {
      const pad = Math.ceil(Math.max(region.width, region.height) * 0.12) + 3;
      offsetX = Math.max(0, Math.floor(region.x) - pad); offsetY = Math.max(0, Math.floor(region.y) - pad);
      const right = Math.min(width, Math.ceil(region.x + region.width) + pad), bottom = Math.min(height, Math.ceil(region.y + region.height) + pad);
      image = image.crop({ x: offsetX, y: offsetY, width: right - offsetX, height: bottom - offsetY });
    }
    let png = image.toPNG();
    if (image !== source.thumbnail && (png.readUInt32BE(16) !== image.getSize().width || png.readUInt32BE(20) !== image.getSize().height)) {
      image = source.thumbnail; offsetX = offsetY = 0; png = image.toPNG();
    }
    return { dataUrl: `data:image/png;base64,${png.toString('base64')}`, width: image === source.thumbnail ? png.readUInt32BE(16) : width, height: image === source.thumbnail ? png.readUInt32BE(20) : height, offsetX, offsetY, displayId: String(display.id) };
  } finally {
    capturing = false;
    if (hide && window && !window.isDestroyed()) { window.show(); window.focus(); }
  }
});

handle('position', payload => resolvePosition(payload));
handle('load-fen', fen => {
  if (typeof fen !== 'string' || fen.length > 200) throw new Error('Paste a valid FEN position.');
  const board = validatePosition(fen.trim());
  const squares = {};
  for (const row of board.board()) for (const p of row) if (p) squares[p.square] = p.color + p.type;
  return { fen: board.fen(), squares, turn: board.turn() };
});
handle('cancel', () => { revision++; stop(); });
handle('analyse', payload => {
  const request = ++revision;
  stop();
  const run = pending.then(() => runAnalysis(payload, request));
  pending = run.catch(() => {});
  return run;
});
async function runAnalysis(payload, request) {
  if (request !== revision) return { canceled: true };
  const { fen, milliseconds } = payload;
  if (typeof fen !== 'string' || fen.length > 200) throw new Error('Invalid position.');
  const board = validatePosition(fen);
  if (board.isCheckmate() || board.isStalemate()) return describeAnalysis(fen, { bestmove: '(none)' });
  if (board.isInsufficientMaterial()) return { terminal: true, title: 'Draw · insufficient material', fen };
  const count = Math.min([3,6,8,12].includes(payload.count) ? payload.count : 6, board.moves().length);
  const key = `${fen}|${milliseconds}|${count}`;
  if (analysisCache.has(key)) return analysisCache.get(key);
  let result = describeAnalysis(fen, await analyse(root, fen, milliseconds, count));
  if (request !== revision) return { canceled: true };
  // Give a short search a second chance if it did not report all available alternatives.
  if (!result.terminal && result.candidates.length < count) {
    const retry = describeAnalysis(fen, await analyse(root, fen, Math.max(750, Number(milliseconds) || 500), count));
    if (request !== revision) return { canceled: true };
    if (retry.candidates.length >= result.candidates.length) result = retry;
  }
  if (analysisCache.size >= 64) analysisCache.delete(analysisCache.keys().next().value);
  if (result.score && result.candidates.length >= count) analysisCache.set(key, result);
  return result;
}
