const $ = id => document.getElementById(id);
const api = window.chessCapture;
const ranks = ['Best', 'Good', 'Mid'];
const state = { player: 'w', squares: null, region: null, templates: null, uncertain: [],
  previousFen: null, lastFrame: null, source: null, busy: false, stateEdited: false, move: null, tileCache: [],
  live: false, session: 0, search: 0, selected: 0, moves: [], startAfterSelection: false };
let selectionStart = null, selectionRect = null, selectionImage = null, editSquare = null;

function status(message, kind = '') {
  $('statusText').textContent = message;
  $('status').className = kind;
  $('liveButton').title = state.live ? message : 'Watch the selected board for moves';
}
function saveSettings() {
  localStorage.setItem('chess-capture-settings', JSON.stringify({ settingsVersion: 2, player: state.player, region: state.region,
    orientation: $('orientation').value, display: $('displaySelect').value, thinkTime: $('thinkTime').value, count: $('moveCount').value }));
}
function setBusy(busy) {
  state.busy = busy;
  for (const element of document.querySelectorAll('header button, details button, details select, details input, details textarea, #clearButton, #moveCount, #selectBoardButton, #testPositionButton, .square')) {
    element.disabled = busy || state.live;
  }
  $('liveButton').disabled = busy && !state.live;
  $('moveCount').disabled = busy;
  $('pinButton').disabled = false;
  $('analyzeButton').disabled = busy || state.live || !state.squares;
  $('analyzeButton').hidden = !state.squares || state.live;
  $('captureButton').textContent = busy ? 'Working…' : 'Capture';
}
async function work(fn) {
  if (state.busy || state.live) return;
  setBusy(true);
  try { await fn(); } catch (error) {
    $('moveTitle').textContent = 'Check position';
    $('moveDescription').textContent = error.message;
    status(error.message, 'error');
  } finally { setBusy(false); }
}
function invalidateResult() {
  state.search++;
  state.move = null;
  state.selected = 0;
  $('rankings').hidden = true;
  $('candidateMoves').replaceChildren();
  $('moveHeading').textContent = 'Suggested moves';
  $('moveTitle').textContent = state.squares ? 'Ready to analyze' : 'Waiting for a board';
  $('moveTitle').classList.remove('has-move');
  $('moveDescription').textContent = state.squares ? 'Check the pieces and side to move.' : 'Capture once or start live to follow both sides.';
  $('evaluation').textContent = '';
  $('moveArrow').style.display = 'none';
  $('moveArrow').replaceChildren();
  document.querySelector('.workspace').classList.remove('opponent');
}
function signed(value) { return (value < 0 ? '−' : '+') + (Math.abs(value) / 100).toFixed(2); }
function formatScore(score) {
  if (!score) return '—';
  return score.type === 'mate' ? (score.value < 0 ? '−' : '+') + 'M' + Math.abs(score.value) : signed(score.value);
}
function selectCandidate(index) {
  const move = state.move?.candidates[index];
  if (!move) return;
  state.selected = index;
  const label = ranks[index] ? ranks[index] + ' move' : 'Move ' + (index + 1);
  $('moveHeading').textContent = state.move.color === state.player ? label : 'Opponent · ' + label;
  $('moveTitle').textContent = move.san;
  $('moveTitle').classList.add('has-move');
  $('moveDescription').textContent = move.description;
  $('evaluation').textContent = formatScore(move.score);
  $('depth').textContent = move.depth ? 'Depth ' + move.depth : '';
  $('continuation').textContent = move.line;
  [...$('candidateMoves').children].forEach((row, i) => row.setAttribute('aria-pressed', String(i === index)));
  showCapture(false);
  renderBoard();
}
function renderCandidates(result) {
  const list = $('candidateMoves');
  list.replaceChildren();
  $('rankings').hidden = false;
  document.querySelector('.workspace').classList.toggle('opponent', result.color !== state.player);
  $('scoreNote').textContent = 'Scores favor ' + (result.color === 'w' ? 'White' : 'Black') + ' when positive. M means mate.';
  result.candidates.forEach((move, i) => {
    const row = document.createElement('button');
    row.className = 'candidate-row';
    row.dataset.rank = i + 1;
    const delta = i === 0 ? '—' : move.delta === null ? '—' : signed(move.delta);
    const values = [ranks[i] || i + 1, move.san, move.from + ' → ' + move.to, formatScore(move.score), delta];
    values.forEach((value, col) => {
      const span = document.createElement('span');
      span.textContent = value;
      if (col === 3 && move.score) span.className = move.score.value >= 0 ? 'positive' : 'negative';
      if (col === 4 && move.delta < 0) span.className = 'negative';
      row.append(span);
    });
    row.title = move.description + ' · ' + move.line;
    row.addEventListener('click', () => selectCandidate(i));
    list.append(row);
  });
  list.scrollTop = 0;
  selectCandidate(0);
}
function squareAt(row, col) {
  return $('orientation').value === 'w' ? 'abcdefgh'[col] + (8 - row) : 'hgfedcba'[col] + (row + 1);
}
function screenPosition(square) {
  const file = square.charCodeAt(0) - 97, rank = Number(square[1]);
  return $('orientation').value === 'w' ? [file, 8 - rank] : [7 - file, rank - 1];
}
function drawArrows() {
  const svg = $('moveArrow');
  svg.replaceChildren();
  const candidates = state.move?.candidates || [];
  svg.style.display = candidates.length ? 'block' : 'none';
  const visible = candidates.slice(0, 3);
  if (state.selected >= 3 && candidates[state.selected]) visible.push(candidates[state.selected]);
  const arrows = visible.map(move => {
    const [fx, fy] = screenPosition(move.from), [tx, ty] = screenPosition(move.to);
    return { move, x: fx * 100 + 50, y: fy * 100 + 50, dx: (tx - fx) * 100, dy: (ty - fy) * 100 };
  });
  const create = (tag, attrs) => {
    const node = document.createElementNS(svg.namespaceURI, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  };
  for (const arrow of arrows) {
    const { move, x, y, dx, dy } = arrow;
    const active = move.rank === state.selected + 1;
    const length = Math.hypot(dx, dy);
    // Fan out collinear moves such as e2–e3 and e2–e4, including promotions.
    const parallel = arrows.filter(a => a.dx * dy === a.dy * dx && a.dx * dx + a.dy * dy > 0 &&
      (a.move.from === move.from || a.move.to === move.to));
    const lane = parallel.indexOf(arrow) - (parallel.length - 1) / 2;
    const bend = lane * Math.min(120, 0.85 * length);
    const cx = x + dx / 2 - dy / length * bend;
    const cy = y + dy / 2 + dx / length * bend;
    const angle = Math.atan2(y + dy - cy, x + dx - cx);
    const ux = Math.cos(angle), uy = Math.sin(angle);
    const head = active ? 36 : 30;
    const tipX = x + dx + ux * 7, tipY = y + dy + uy * 7;
    const shaftX = tipX - ux * head * 0.75, shaftY = tipY - uy * head * 0.75;
    const group = create('g', { 'data-rank': move.rank, 'data-active': active, 'data-from': move.from, 'data-to': move.to });
    group.append(create('path', { d: `M${x} ${y} Q${cx} ${cy} ${shaftX} ${shaftY}`, fill:'none',
      stroke:'currentColor', 'stroke-width':active ? 17 : 13, 'stroke-linecap':'round' }));
    group.append(create('path', { d: `M0 0 L${-head} ${head * .68} L${-head * .78} 0 L${-head} ${-head * .68} Z`,
      fill:'currentColor', transform:`translate(${tipX} ${tipY}) rotate(${angle * 180 / Math.PI})` }));
    if (active) svg.append(group);
    else svg.prepend(group);
  }
}
function renderBoard() {
  $('board').replaceChildren();
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const square = squareAt(row, col), piece = state.squares?.[square];
    const cell = document.createElement('button');
    cell.className = `square${(row + col) % 2 ? ' dark' : ''}${state.uncertain.includes(square) ? ' uncertain' : ''}`;
    const candidate = state.move?.candidates[state.selected];
    if (candidate?.from === square) cell.classList.add('move-from');
    if (candidate?.to === square) cell.classList.add('move-to');
    cell.dataset.square = square;
    cell.setAttribute('aria-label', `${square}: ${piece || 'empty'}`);
    cell.disabled = state.busy || state.live || !state.squares;
    cell.tabIndex = state.squares ? 0 : -1;
    cell.addEventListener('click', () => openPieceEditor(square));
    if (piece) { const img = document.createElement('img'); img.src = `../assets/pieces/${piece}.png`; img.alt = piece; cell.append(img); }
    if (col === 0) { const span = document.createElement('span'); span.className = 'coord rank'; span.textContent = square[1]; cell.append(span); }
    if (row === 7) { const span = document.createElement('span'); span.className = 'coord file'; span.textContent = square[0]; cell.append(span); }
    $('board').append(cell);
  }
  $('boardEmpty').hidden = !!state.squares;
  const turn = $('turnSelect').value;
  $('turnLabel').textContent = state.squares ? (turn === 'w' ? 'White' : 'Black') + ' to move · ' + (turn === state.player ? 'You' : 'Opponent') : 'Board';
  $('boardStatus').textContent = !state.squares ? 'Chess.com · Neo pieces' : state.uncertain.length
    ? state.uncertain.length + ' to review in orange' : state.live ? '● Watching board' : 'Click a square to edit';
  $('selectBoardButton').textContent = state.region ? 'Change area' : 'Select area';
  $('history').hidden = !state.moves.length;
  $('history').textContent = 'Recent  ' + state.moves.slice(-8).map((move, index, recent) => {
    const white = ((recent.length - index) % 2 === 0) === (turn === 'w');
    return (white ? '○ ' : '● ') + move;
  }).join('   ');
  drawArrows();
}

async function imageFromUrl(url) {
  const image = new Image(); image.src = url;
  await image.decode(); return image;
}
function pixels(image) {
  const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0); return context.getImageData(0, 0, canvas.width, canvas.height);
}
function updatePositionFields(fen) {
  const parts = fen.split(' ');
  $('fenInput').value = fen; $('turnSelect').value = parts[1]; $('epSquare').value = parts[3];
  for (const box of document.querySelectorAll('.castling input')) box.checked = parts[2].includes(box.value);
  state.stateEdited = false;
}
async function analyzeCurrent() {
  if (!state.squares) throw new Error('Capture a board or load a FEN first.');
  invalidateResult();
  renderBoard();
  const castling = [...document.querySelectorAll('.castling input:checked')].map(x => x.value).join('') || '-';
  const resolved = await api.position({ squares: state.squares, turn: $('turnSelect').value,
    previousFen: state.previousFen, castling: state.stateEdited ? castling : '-', ep: state.stateEdited ? $('epSquare').value.trim() || '-' : '-',
    overrideState: state.stateEdited });
  await analyzeResolved(resolved);
}
async function analyzeResolved(resolved) {
  invalidateResult();
  const token = state.search;
  state.previousFen = resolved.fen;
  state.confirmed = signature(state.squares);
  updatePositionFields(resolved.fen);
  $('positionNote').textContent = resolved.note;
  state.uncertain = [];
  renderBoard();
  status('Analyzing ' + ($('turnSelect').value === 'w' ? 'White' : 'Black') + ' to move…', 'busy');
  $('moveTitle').textContent = 'Thinking…';
  $('moveDescription').textContent = '';
  const result = await api.analyse({ fen: resolved.fen, milliseconds: Number($('thinkTime').value), count: Number($('moveCount').value) });
  if (token !== state.search || result.canceled) return;
  if (result.terminal) {
    $('moveTitle').textContent = result.title;
    $('turnLabel').textContent = result.title;
    $('moveDescription').textContent = 'No move to recommend.';
    status(result.title); return;
  }
  state.move = result;
  renderCandidates(result);
  const color = result.color === 'w' ? 'White' : 'Black';
  status(color + ' to move · ' + result.description + (result.color !== state.player ? ' · Opponent' : ''));
}
async function readFrame(frame) {
  const image = frame.canvas || await imageFromUrl(frame.dataUrl);
  const offsetX = frame.offsetX || 0, offsetY = frame.offsetY || 0;
  const localRegion = { ...state.region, x: state.region.x - offsetX, y: state.region.y - offsetY };
  const data = frame.canvas ? image.getContext('2d').getImageData(0, 0, image.width, image.height) : pixels(image);
  const detected = BoardVision.recognize(data, localRegion, state.templates, $('orientation').value, state.tileCache);
  return { frame, image, detected, offsetX, offsetY };
}
function displayFrame({ frame, image, detected, offsetX, offsetY }) {
  state.lastFrame = frame; state.source = 'capture';
  state.region = { ...state.region, x: detected.rect.x + offsetX, y: detected.rect.y + offsetY, width: detected.rect.width, height: detected.rect.height };
  saveSettings();
  state.squares = detected.squares; state.uncertain = detected.uncertain;
  const crop = $('capturedBoard');
  crop.width = Math.round(detected.rect.width); crop.height = Math.round(detected.rect.height);
  crop.getContext('2d').drawImage(image, detected.rect.x, detected.rect.y, detected.rect.width, detected.rect.height, 0, 0, crop.width, crop.height);
  $('showCaptureButton').hidden = false;
  showCapture(false);
  renderBoard();
}
async function processFrame(frame) {
  $('turnSelect').value = state.player;
  invalidateResult();
  status('Reading the board…', 'busy');
  const read = await readFrame(frame);
  state.moves = [];
  displayFrame(read);
  if (state.uncertain.length) {
    $('moveTitle').textContent = 'Check the board';
    $('moveDescription').textContent = 'Review the orange squares. Click a square to fix it, then analyze the board.';
    status('Compare the pieces with Show capture.', 'error');
    return;
  }
  await analyzeCurrent();
}

function signature(squares) {
  return Object.keys(squares).filter(s => squares[s]).sort().map(s => s + squares[s]).join('');
}
function liveControls() {
  $('liveButton').setAttribute('aria-pressed', String(state.live));
  $('liveButton').querySelector('span').textContent = state.live ? 'Stop live' : 'Start live';
  setBusy(state.busy);
  renderBoard();
}
async function stopLive(message = 'Live stopped. The last position is available for review.', error = false) {
  if (!state.live) return;
  state.live = false;
  state.session++;
  state.search++;
  clearTimeout(state.timer);
  releaseStream();
  if ($('moveTitle').textContent === 'Thinking…') invalidateResult();
  $('liveButton').disabled = true;
  await Promise.all([api.cancel(), api.watch(null), setPinned(!!state.pinBeforeLive)]);
  liveControls();
  status(message, error ? 'error' : '');
}
async function startLive() {
  if (state.live || state.busy) return;
  if (!state.region) {
    state.startAfterSelection = true;
    await capture(true);
    if (!$('selectionDialog').open) state.startAfterSelection = false;
    return;
  }
  setBusy(true);
  try {
    await api.watch(state.region);
    state.pinBeforeLive = $('pinButton').getAttribute('aria-pressed') === 'true';
    await setPinned(true);
    state.live = true;
    const session = ++state.session;
    const validBase = state.source !== 'sample' && state.squares && !state.stateEdited && !state.uncertain.length &&
      state.previousFen && state.confirmed === signature(state.squares);
    const tracker = { base: validBase ? state.previousFen : null, accepted: validBase ? signature(state.squares) : null,
      pending: null, misses: 0, seen: false };
    if (!validBase) { invalidateResult(); state.moves = []; state.squares = null; showCapture(false); $('showCaptureButton').hidden = true; }
    $('positionDetails').open = false;
    status('Live · waiting for a stable board');
    state.timer = setTimeout(() => beginWatching(session, tracker), 100);
  } catch (error) { status(error.message, 'error'); $('moveDescription').textContent = error.message; }
  finally { setBusy(false); liveControls(); }
}
function liveIssue(tracker, message) {
  tracker.pending = null;
  if (++tracker.misses < 3) return;
  if (state.move || $('moveTitle').textContent === 'Thinking…') {
    invalidateResult(); renderBoard(); api.cancel().catch(() => {});
  }
  $('moveTitle').textContent = 'Waiting for board';
  $('moveDescription').textContent = message;
  status(message, 'error');
}
function releaseStream() {
  if (!state.video) return;
  for (const track of state.video.srcObject.getTracks()) track.stop();
  state.video.srcObject = null;
  state.video = null;
}
async function beginWatching(session, tracker) {
  if (state.session !== session) return;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ audio: false, video: {
      frameRate: { ideal: 15, max: 20 }, width: { ideal: state.region.frameWidth }, height: { ideal: state.region.frameHeight }
    } });
    if (state.session !== session) { stream.getTracks().forEach(t => t.stop()); return; }
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    state.video = video;
    await video.play();
  } catch {
    // The existing one-shot capture path also works on systems without a stream.
    if (state.session === session) releaseStream();
  }
  if (state.session === session) pollBoard(session, tracker);
}
function streamFrame(tracker) {
  const video = state.video;
  const { x, y, width, height, frameWidth, frameHeight, displayId } = state.region;
  if (!video.videoWidth || !video.videoHeight || video.srcObject.getVideoTracks()[0]?.readyState !== 'live') {
    releaseStream(); return null;
  }
  const sx = video.videoWidth / frameWidth, sy = video.videoHeight / frameHeight;
  if (Math.abs(sx / sy - 1) > 0.02) { releaseStream(); return null; }
  // Compare a small sample of the selected rectangle before classifying pieces.
  if (!tracker.probe) {
    const probe = document.createElement('canvas');
    probe.width = probe.height = 96;
    tracker.probe = probe.getContext('2d', { willReadFrequently:true });
  }
  const context = tracker.probe;
  context.drawImage(video, x*sx, y*sy, width*sx, height*sy, 0, 0, 96, 96);
  const sample = context.getImageData(0, 0, 96, 96).data;
  let changed = 0;
  if (tracker.sample) for (let i = 0; i < sample.length; i += 4) {
    if (Math.abs(sample[i] - tracker.sample[i]) + Math.abs(sample[i+1] - tracker.sample[i+1]) +
        Math.abs(sample[i+2] - tracker.sample[i+2]) > 48 && ++changed > 5) break;
  }
  if (tracker.sample && changed <= 5 && tracker.seen && !tracker.pending && !tracker.misses &&
      performance.now() - tracker.classifiedAt < 1200) return null;
  tracker.classifiedAt = performance.now();
  tracker.sample = sample;
  const pad = Math.ceil(width * 0.1);
  const offsetX = Math.max(0, Math.floor(x) - pad), offsetY = Math.max(0, Math.floor(y) - pad);
  const canvas = document.createElement('canvas');
  canvas.width = Math.min(frameWidth, Math.ceil(x + width) + pad) - offsetX;
  canvas.height = Math.min(frameHeight, Math.ceil(y + height) + pad) - offsetY;
  canvas.getContext('2d', { willReadFrequently:true }).drawImage(video, offsetX*sx, offsetY*sy, canvas.width*sx, canvas.height*sy, 0, 0, canvas.width, canvas.height);
  return { canvas, width:frameWidth, height:frameHeight, offsetX, offsetY, displayId };
}
async function pollBoard(session, tracker) {
  if (!state.live || session !== state.session) return;
  const valid = () => state.live && session === state.session;
  try {
    const frame = state.video ? streamFrame(tracker) : await api.capture($('displaySelect').value, state.region, true);
    if (!valid() || !frame) return;
    if (frame.width !== state.region.frameWidth || frame.height !== state.region.frameHeight) {
      await stopLive('Screen size changed. Select the board again.', true); return;
    }
    const read = await readFrame(frame);
    if (!valid()) return;
    const { squares, uncertain, rect } = read.detected;
    if (!rect.aligned || uncertain.length) {
      liveIssue(tracker, 'Keep the full board visible. Clear any arrows, or stop live to adjust the area.'); return;
    }
    const key = signature(squares);
    if (tracker.seen && key === tracker.accepted && !tracker.misses) {
      tracker.pending = null; return;
    }
    // Confirm an unknown starting board twice. Later moves have a legal predecessor.
    if (!tracker.base && tracker.pending !== key) { tracker.pending = key; return; }
    const resolved = await api.position({ squares, turn: state.stateEdited ? $('turnSelect').value : state.player,
      previousFen: tracker.base, tracking: true, overrideState: state.stateEdited,
      castling: [...document.querySelectorAll('.castling input:checked')].map(x => x.value).join('') || '-',
      ep: $('epSquare').value.trim() || '-' });
    if (!valid()) return;
    if (resolved.unmatched) {
      liveIssue(tracker, 'Move sequence unclear. Stop live and capture again to resync.'); return;
    }
    const unchanged = key === tracker.accepted;
    tracker.pending = null; tracker.misses = 0; tracker.seen = true;
    tracker.base = resolved.fen; tracker.accepted = key;
    if (unchanged && state.move && state.move.fen === resolved.fen) {
      status('Live · following both sides'); return;
    }
    if (!resolved.moves) state.moves = [];
    else state.moves.push(...resolved.moves);
    displayFrame(read);
    // Keep sampling while the engine runs. Only the newest position may update the list.
    const analysis = analyzeResolved(resolved);
    const token = state.search;
    analysis.catch(error => {
      if (valid() && state.search === token) stopLive(error.message, true);
    });
  } catch (error) {
    if (valid()) liveIssue(tracker, error.message);
  } finally {
    if (valid()) state.timer = setTimeout(() => pollBoard(session, tracker), tracker.misses ? 90 : state.video ? 45 : 95);
  }
}
$('liveButton').addEventListener('click', () => state.live ? stopLive() : startLive());
async function setPinned(enabled) {
  await api.pin(enabled);
  $('pinButton').setAttribute('aria-pressed', String(enabled));
}
$('pinButton').addEventListener('click', () => setPinned($('pinButton').getAttribute('aria-pressed') !== 'true'));
$('moveCount').addEventListener('change', () => {
  saveSettings();
  if (state.live && state.previousFen && (state.move || $('moveTitle').textContent === 'Thinking…')) {
    const analysis = analyzeResolved({ fen: state.previousFen, note: $('positionNote').textContent });
    const token = state.search;
    analysis.catch(error => { if (state.live && state.search === token) stopLive(error.message, true); });
  } else if (state.move) work(analyzeCurrent);
});
$('copyFen').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('fenInput').value);
    status('FEN copied.');
  } catch { $('fenInput').select(); status('Press Ctrl+C to copy the selected FEN.'); }
});
function showCapture(show) {
  $('capturedBoard').hidden = !show;
  $('board').inert = show;
  $('showCaptureButton').textContent = show ? 'Show detected pieces' : 'Show capture';
  $('showCaptureButton').setAttribute('aria-pressed', String(show));
}
$('showCaptureButton').addEventListener('click', () => showCapture($('capturedBoard').hidden));

async function capture(selectNew = false) {
  await work(async () => {
    if (!state.templates) throw new Error('Piece references have not loaded. Run setup and restart the app.');
    invalidateResult(); renderBoard();
    status('Capturing your screen…', 'busy');
    const frame = await api.capture($('displaySelect').value, selectNew ? null : state.region);
    if (selectNew || !state.region || state.region.displayId !== frame.displayId || state.region.frameWidth !== frame.width || state.region.frameHeight !== frame.height) {
      await openSelection(frame); return;
    }
    await processFrame(frame);
  });
}

async function openSelection(frame) {
  state.selectionFrame = frame;
  selectionImage = await imageFromUrl(frame.dataUrl);
  const canvas = $('selectionCanvas'); canvas.width = frame.width; canvas.height = frame.height;
  selectionStart = null; selectionRect = null;
  $('confirmSelection').disabled = true;
  $('selectionInfo').textContent = 'Drag around the whole board · edges align automatically · Esc to cancel';
  drawSelection(); $('selectionDialog').showModal();
  status('Select the board area in the captured screen.');
}
function pointerPosition(event) {
  const canvas = $('selectionCanvas'), bounds = canvas.getBoundingClientRect();
  return { x: Math.max(0, Math.min(canvas.width, (event.clientX - bounds.left) * canvas.width / bounds.width)),
    y: Math.max(0, Math.min(canvas.height, (event.clientY - bounds.top) * canvas.height / bounds.height)) };
}
function drawSelection() {
  const canvas = $('selectionCanvas'), context = canvas.getContext('2d');
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.drawImage(selectionImage, 0, 0);
  context.fillStyle = '#07110bc0'; context.fillRect(0, 0, canvas.width, canvas.height);
  if (!selectionRect) return;
  const { x, y, width, height } = selectionRect;
  if (!width || !height) return;
  context.drawImage(selectionImage, x, y, width, height, x, y, width, height);
  context.strokeStyle = '#c4f484'; context.lineWidth = Math.max(2, canvas.width / 800);
  context.strokeRect(x, y, width, height);
  context.lineWidth = Math.max(1, canvas.width / 1600); context.strokeStyle = '#c4f48480';
  for (let i = 1; i < 8; i++) {
    context.beginPath(); context.moveTo(x + i * width / 8, y); context.lineTo(x + i * width / 8, y + height); context.stroke();
    context.beginPath(); context.moveTo(x, y + i * height / 8); context.lineTo(x + width, y + i * height / 8); context.stroke();
  }
}
$('selectionCanvas').addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  selectionStart = pointerPosition(event); selectionRect = null; $('confirmSelection').disabled = true;
  $('selectionCanvas').setPointerCapture(event.pointerId);
});
$('selectionCanvas').addEventListener('pointermove', event => {
  if (!selectionStart) return;
  const point = pointerPosition(event);
  selectionRect = { x: Math.round(Math.min(point.x, selectionStart.x)), y: Math.round(Math.min(point.y, selectionStart.y)),
    width: Math.round(Math.abs(point.x - selectionStart.x)), height: Math.round(Math.abs(point.y - selectionStart.y)) };
  drawSelection();
  const valid = selectionRect.width >= 160 && selectionRect.height >= 160 && Math.abs(selectionRect.width / selectionRect.height - 1) <= 0.15;
  $('confirmSelection').disabled = !valid;
  $('selectionInfo').textContent = `${selectionRect.width} × ${selectionRect.height} pixels · ${valid ? 'The grid will align automatically when you release' : 'Select the whole board, at least 160 × 160 pixels'}`;
});
$('selectionCanvas').addEventListener('pointerup', () => {
  selectionStart = null;
  if (!selectionRect || $('confirmSelection').disabled) return;
  const aligned = BoardVision.refineBoardRect(pixels(selectionImage), selectionRect);
  if (aligned.aligned) {
    selectionRect = { x: aligned.x, y: aligned.y, width: aligned.width, height: aligned.height };
    drawSelection();
    $('selectionInfo').textContent = 'Grid aligned automatically · confirm that all 64 squares are inside';
  } else {
    $('selectionInfo').textContent = 'Grid not found · adjust the edges around the complete board';
    $('confirmSelection').disabled = Math.abs(selectionRect.width / selectionRect.height - 1) > 0.06;
  }
});
$('selectionCanvas').addEventListener('pointercancel', () => { selectionStart = null; });
$('cancelSelection').addEventListener('click', () => { state.startAfterSelection = false; $('selectionDialog').close(); status('Selection canceled. Click Capture when ready.'); });
$('selectionDialog').addEventListener('cancel', () => { state.startAfterSelection = false; status('Selection canceled.'); });
$('confirmSelection').addEventListener('click', () => {
  if (!selectionRect) return;
  state.region = { ...selectionRect, displayId: state.selectionFrame.displayId, frameWidth: state.selectionFrame.width, frameHeight: state.selectionFrame.height };
  state.previousFen = null; state.stateEdited = false;
  saveSettings(); $('selectionDialog').close();
  const frame = state.selectionFrame;
  state.selectionFrame = null; selectionImage = null;
  $('selectionCanvas').width = 1;
  state.moves = []; state.tileCache = [];
  if (state.startAfterSelection) {
    state.startAfterSelection = false;
    state.squares = null; state.lastFrame = null;
    startLive();
  } else work(() => processFrame(frame));
});

function openPieceEditor(square) {
  if (!state.squares || state.busy || state.live) return;
  editSquare = square; $('pieceHeading').textContent = `Piece on ${square}`; $('pieceDialog').showModal();
}
function setPiece(piece) {
  if (!editSquare) return;
  state.squares[editSquare] = piece;
  state.uncertain = state.uncertain.filter(s => s !== editSquare);
  state.source = 'edited'; state.moves = [];
  invalidateResult(); renderBoard(); $('pieceDialog').close();
  status('Board edited. Check the side to move, then click Analyze board.');
}
for (const key of BoardVision.KEYS) {
  const button = document.createElement('button'), image = document.createElement('img');
  const name = `${key[0] === 'w' ? 'White' : 'Black'} ${({ p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' })[key[1]]}`;
  image.src = `../assets/pieces/${key}.png`; image.alt = name; button.title = name; button.setAttribute('aria-label', name);
  button.append(image); button.addEventListener('click', () => setPiece(key)); $('piecePalette').append(button);
}
$('emptySquareButton').addEventListener('click', () => setPiece(null));
$('closePieceDialog').addEventListener('click', () => $('pieceDialog').close());

function playerButtons() {
  for (const [id, color] of [['whiteButton', 'w'], ['blackButton', 'b']]) {
    $(id).classList.toggle('selected', state.player === color); $(id).setAttribute('aria-pressed', String(state.player === color));
  }
}
function setPlayer(color) {
  state.moves = []; state.player = color; $('turnSelect').value = color; $('orientation').value = color;
  playerButtons(); invalidateResult(); renderBoard(); saveSettings();
  if (state.source === 'capture' && state.lastFrame && state.region) work(() => processFrame(state.lastFrame));
  else status(`Playing ${color === 'w' ? 'White' : 'Black'}. Capture when it’s your turn.`);
}
$('whiteButton').addEventListener('click', () => setPlayer('w'));
$('blackButton').addEventListener('click', () => setPlayer('b'));
$('captureButton').addEventListener('click', () => capture());
$('selectBoardButton').addEventListener('click', () => capture(true));
$('analyzeButton').addEventListener('click', () => work(analyzeCurrent));
$('displaySelect').addEventListener('change', () => { state.region = null; saveSettings(); renderBoard(); status('Screen changed. Capture to select the board.'); });
$('orientation').addEventListener('change', () => {
  invalidateResult(); renderBoard(); saveSettings();
  if (state.source === 'capture' && state.lastFrame && state.region) work(() => processFrame(state.lastFrame));
});
$('thinkTime').addEventListener('change', () => { saveSettings(); if (state.move) work(analyzeCurrent); });
for (const element of [$('turnSelect'), $('epSquare'), ...document.querySelectorAll('.castling input')]) {
  element.addEventListener('change', () => { state.stateEdited = true; invalidateResult(); renderBoard(); status('Position details changed. Click Analyze board to update the suggestion.'); });
}
$('clearButton').addEventListener('click', () => {
  state.moves = []; state.squares = null; state.previousFen = null; state.lastFrame = null; state.source = null; state.uncertain = []; state.stateEdited = false;
  state.confirmed = null; state.tileCache = [];
  $('turnSelect').value = state.player; $('fenInput').value = ''; $('epSquare').value = '-';
  for (const box of document.querySelectorAll('.castling input')) box.checked = false;
  $('positionNote').textContent = 'Screenshots and analysis stay on this computer.';
  showCapture(false); $('showCaptureButton').hidden = true;
  setBusy(false); invalidateResult(); renderBoard(); status('Position reset. Your selected board area is saved.');
});
async function loadAndAnalyze(fen, source = 'fen') {
  const position = await api.loadFen(fen);
  state.moves = [];
  state.squares = position.squares; state.previousFen = position.fen; state.source = source; state.uncertain = [];
  showCapture(false); $('showCaptureButton').hidden = true;
  updatePositionFields(position.fen); invalidateResult(); renderBoard(); await analyzeCurrent();
}
$('loadFenButton').addEventListener('click', () => work(() => loadAndAnalyze($('fenInput').value)));
$('testPositionButton').addEventListener('click', () => work(() => loadAndAnalyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'sample')));

async function init() {
  setBusy(true);
  try {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('chess-capture-settings') || '{}'); } catch { /* Use clean defaults. */ }
    state.player = saved.player === 'b' ? 'b' : 'w'; state.region = saved.region || null;
    $('orientation').value = saved.orientation === 'b' ? 'b' : 'w'; $('turnSelect').value = state.player;
    if (['100', '250', '500', '1000', '2500', '5000', '10000'].includes(saved.thinkTime) && (saved.settingsVersion === 2 || saved.thinkTime !== '2500')) $('thinkTime').value = saved.thinkTime;
    if (['3', '6', '8', '12'].includes(saved.count)) $('moveCount').value = saved.count;
    playerButtons();
    const displays = await api.displays();
    for (const display of displays) {
      const option = document.createElement('option'); option.value = display.id;
      option.textContent = `${display.name}${display.primary ? ' · main' : ''}`; $('displaySelect').append(option);
    }
    $('displaySelect').value = displays.some(d => d.id === saved.display) ? saved.display : (displays.find(d => d.primary) || displays[0])?.id;
    const images = await Promise.all(BoardVision.KEYS.map(async key => [key, pixels(await imageFromUrl(`../assets/pieces/${key}.png`))]));
    state.templates = BoardVision.prepareTemplates(Object.fromEntries(images));
    invalidateResult(); renderBoard(); status('Ready · use Capture or Start live');
  } catch (error) { status(`Setup needed: ${error.message}`, 'error'); }
  finally { setBusy(false); }
}
init();
