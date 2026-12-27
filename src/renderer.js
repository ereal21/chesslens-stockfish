const $ = id => document.getElementById(id);
const api = window.chessCapture;
// Ordinal ranks, not subjective quality grades. Matching badges work without color.
const ranks = ['Best', '2nd', '3rd', '4th', '5th'];
const rankNames = ['Best move', 'Second choice', 'Third choice', 'Fourth choice', 'Fifth choice'];
const state = { player: 'w', squares: null, region: null, templates: null, uncertain: [],
  previousFen: null, lastFrame: null, source: null, busy: false, stateEdited: false, move: null, tileCache: [],
  live: false, session: 0, search: 0, ply: 0, selected: 0, moves: [], startAfterSelection: false };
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
let study = null, gamePly = 0, fileRead = 0, importing = false;
function updateStudyControls() {
  $('pgnOpen').disabled = $('emptyImport').disabled = !!(state.live || state.busy || importing);
  $('emptyFen').disabled = !!(state.live || state.busy || study);
  if (!study) return;
  for (const id of ['captureButton','liveButton','selectBoardButton','testPositionButton','turnSelect','epSquare','loadFenButton','whiteButton','blackButton']) $(id).disabled = true;
  $('fenInput').readOnly = true;
  for (const box of document.querySelectorAll('.castling input, .square')) box.disabled = true;
  $('pgnStart').disabled = $('pgnPrevious').disabled = gamePly === 0;
  $('pgnNext').disabled = $('pgnEnd').disabled = gamePly === study.moves.length;
  $('pgnJump').value = String(gamePly);
}
function setBusy(busy) {
  state.busy = busy;
  for (const element of document.querySelectorAll('header button, details button, details select, details input, details textarea, #clearButton, #moveCount, #selectBoardButton, #testPositionButton, .square')) {
    element.disabled = busy || state.live || (element.classList.contains('square') && (state.ply > 0 || !state.squares));
  }
  if (!state.templates) { $('captureButton').disabled = true; $('selectBoardButton').disabled = true; }
  $('liveButton').disabled = !state.templates || (busy && !state.live);
  $('moveCount').disabled = busy;
  $('pinButton').disabled = false;
  $('analyzeButton').disabled = busy || state.live || !state.squares;
  $('analyzeButton').hidden = !state.squares || state.live;
  $('captureButton').textContent = busy ? 'Working…' : 'Capture';
  updateStudyControls();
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
  state.selected = 0; state.ply = 0;
  $('rankings').hidden = true;
  $('candidateMoves').replaceChildren();
  $('moveHeading').textContent = 'Suggested moves';
  $('moveTitle').textContent = state.squares ? 'Ready to analyze' : 'Waiting for a board';
  $('moveTitle').classList.remove('has-move');
  $('depth').textContent = ''; $('pvSteps').replaceChildren();
  $('moveDescription').textContent = state.squares ? 'Check the pieces and side to move.' : 'Capture once or start live to follow both sides.';
  $('evaluation').textContent = '';
  $('moveArrow').style.display = 'none';
  $('moveArrow').replaceChildren();
  document.querySelector('.workspace').classList.remove('opponent', 'opponent-arrow');
}
function signed(value) { return (value < 0 ? '−' : '+') + (Math.abs(value) / 100).toFixed(2); }
function formatScore(score) {
  if (!score) return '—';
  if (!Number.isFinite(score.value)) return '—';
  const limit = score.lowerbound || score.bound === 'lowerbound' ? '≥' : score.upperbound || score.bound === 'upperbound' ? '≤' : '';
  return limit + (score.type === 'mate' ? (score.value < 0 ? '−' : '+') + 'M' + Math.abs(score.value) : signed(score.value));
}
function selectCandidate(index) {
  const move = state.move?.candidates[index];
  if (!move) return;
  state.selected = index;
  state.ply = 0;
  const label = rankNames[index] || 'Choice ' + (index + 1);
  $('moveHeading').textContent = state.move.color === state.player ? label : 'Opponent · ' + label;
  $('moveTitle').textContent = move.san;
  $('moveTitle').classList.add('has-move');
  $('moveDescription').textContent = move.description;
  $('evaluation').textContent = formatScore(move.score);
  $('depth').textContent = move.depth ? 'Depth ' + move.depth : '';
  buildVariation(move);
  [...$('candidateMoves').children].forEach((row, i) => row.setAttribute('aria-pressed', String(i === index)));
  showCapture(false);
  renderBoard();
}
// Decode only the placement of a validated engine position. Never move a piece
// on the captured board or send the preview to the engine/capture tracker.
function squaresForPreview(fen) {
  const ranks = (fen || '').split(' ')[0].split('/');
  if (ranks.length !== 8) return null;
  const squares = {};
  for (let r = 0; r < 8; r++) {
    let file = 0;
    for (const token of ranks[r]) {
      if (/^[1-8]$/.test(token)) file += +token;
      else {
        if (!/^[prnbqk]$/i.test(token) || file >= 8) return null;
        squares['abcdefgh'[file++] + (8 - r)] = (token === token.toUpperCase() ? 'w' : 'b') + token.toLowerCase();
      }
    }
    if (file !== 8) return null;
  }
  return squares;
}
function currentVariation() { return state.move?.candidates[state.selected]?.steps || []; }
function activeStep() { return state.ply > 0 ? currentVariation()[state.ply - 1] : null; }
function updateVariation() {
  const steps = currentVariation(), step = activeStep();
  $('pvPrevious').disabled = $('pvRoot').disabled = !state.ply;
  $('pvNext').disabled = state.ply >= steps.length;
  for (const button of $('pvSteps').children) button.setAttribute('aria-pressed', String(+button.dataset.ply === state.ply));
  $('pvStatus').textContent = step
    ? 'After ' + (step.color === 'w' ? 'White' : 'Black') + ' plays ' + step.san + ' · ' + state.ply + '/' + steps.length
    : 'Analysis position · choose a move to preview';
}
function setPly(ply) {
  const steps = currentVariation();
  if (!Number.isInteger(ply) || ply < 0 || ply > steps.length) return;
  state.ply = ply; updateVariation(); showCapture(false); renderBoard();
}
function buildVariation(move) {
  const steps = currentVariation(), list = $('pvSteps');
  list.replaceChildren();
  $('continuation').textContent = move.line || move.san;
  $('continuation').hidden = !!steps.length;
  $('pvPanel').hidden = !steps.length;
  let number = Number(state.move.fen?.split(' ')[5]) || 1;
  steps.forEach((step, index) => {
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.ply = index + 1;
    button.textContent = number + (step.color === 'w' ? '. ' : '… ') + step.san;
    button.setAttribute('aria-label', 'Preview ' + (step.color === 'w' ? 'White' : 'Black') + ' ' + step.san + ', ply ' + (index + 1));
    button.addEventListener('click', () => setPly(index + 1)); list.append(button);
    if (step.color === 'b') number++;
  });
  updateVariation();
}
$('pvPrevious').addEventListener('click', () => setPly(state.ply - 1));
$('pvNext').addEventListener('click', () => setPly(state.ply + 1));
$('pvRoot').addEventListener('click', () => setPly(0));
function renderCandidates(result) {
  const list = $('candidateMoves');
  list.replaceChildren();
  $('rankings').hidden = false;
  document.querySelector('.workspace').classList.toggle('opponent', result.color !== state.player);
  $('scoreNote').textContent = 'Positive favors ' + (result.color === 'w' ? 'White' : 'Black') + '. 1.00 = one pawn; M = mate. Vs best compares equal-depth scores.';
  result.candidates.forEach((move, i) => {
    const row = document.createElement('button');
    row.className = 'candidate-row';
    row.dataset.rank = i + 1;
    const delta = i === 0 || !Number.isFinite(move.delta) ? '—' : signed(move.delta);
    const values = [i === 0 ? '① Best' : '#' + (i + 1), move.san, move.from + ' → ' + move.to, formatScore(move.score), delta];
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
  const step = activeStep();
  const visible = step ? [{ ...step, rank: state.selected + 1 }] : candidates.slice(0, ranks.length);
  if (!step && state.selected >= ranks.length && candidates[state.selected]) visible.push(candidates[state.selected]);
  document.querySelector('.workspace').classList.toggle('opponent-arrow', (step?.color || state.move?.color) !== state.player && !!candidates.length);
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
    if (!length) continue;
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
    const bx = (x + 2 * cx + shaftX) / 4, by = (y + 2 * cy + shaftY) / 4;
    group.append(create('circle', {cx:bx, cy:by, r:14, fill:'#15211b', stroke:'currentColor', 'stroke-width':3}));
    const badge = create('text', {x:bx, y:by + 6.5, 'text-anchor':'middle', fill:'white', 'font-size':19, 'font-weight':700});
    badge.textContent = move.rank; group.append(badge);
    if (active) svg.append(group);
    else svg.prepend(group);
  }
}
function renderBoard() {
  window.gameReport?.refreshPosition(state, activeStep());
  const step = activeStep(), diagram = step ? squaresForPreview(step.fen) : null;
  const pieces = diagram || state.squares;
  const grid = document.createDocumentFragment();
  for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
    const square = squareAt(row, col), piece = pieces?.[square];
    const cell = document.createElement('button');
    cell.className = `square${(row + col) % 2 ? ' dark' : ''}${state.uncertain.includes(square) ? ' uncertain' : ''}`;
    const candidate = step || state.move?.candidates[state.selected];
    if (candidate?.from === square) cell.classList.add('move-from');
    if (candidate?.to === square) cell.classList.add('move-to');
    cell.dataset.square = square;
    cell.setAttribute('aria-label', `${square}: ${piece || 'empty'}`);
    cell.disabled = state.busy || state.live || !!study || !!step || !state.squares;
    cell.tabIndex = state.squares ? 0 : -1;
    cell.addEventListener('click', () => openPieceEditor(square));
    if (piece) { const img = document.createElement('img'); img.src = `../assets/diagram/${piece}.svg`; img.alt = piece; cell.append(img); }
    if (col === 0) { const span = document.createElement('span'); span.className = 'coord rank'; span.textContent = square[1]; cell.append(span); }
    if (row === 7) { const span = document.createElement('span'); span.className = 'coord file'; span.textContent = square[0]; cell.append(span); }
    grid.append(cell);
  }
  $('board').replaceChildren(grid);
  $('boardEmpty').hidden = !!state.squares;
  const turn = $('turnSelect').value;
  $('turnLabel').textContent = state.squares ? (turn === 'w' ? 'White' : 'Black') + ' to move · ' + (turn === state.player ? 'You' : 'Opponent') : 'Board';
  if (state.captureReview && state.squares) $('turnLabel').textContent = 'Captured board · unverified';
  const displayedTurn = step ? (step.color === 'w' ? 'b' : 'w') : turn;
  document.querySelector('.workspace').classList.toggle('opponent-turn', !!state.squares && !state.captureReview && displayedTurn !== state.player);
  if (step) $('turnLabel').textContent = 'Line preview · ' + (step.color === 'w' ? 'Black' : 'White') + ' to move';
  $('boardStatus').textContent = step ? 'After ' + (step.color === 'w' ? 'White' : 'Black') + ' played ' + step.san : !state.squares ? 'Chess.com · Neo pieces' : state.uncertain.length
    ? state.uncertain.length + ' to review in orange' : state.captureReview ? 'Check the position before analyzing' : state.live ? '● Watching board' : 'Click a square to edit';
  if (study && !step) $('boardStatus').textContent = 'Recorded game position';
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
  if (study) return analyzeResolved({ fen:gamePosition(), note:'Exact position from the recorded game.' });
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
  state.previousFen = resolved.fen; state.captureReview = false;
  state.confirmed = signature(state.squares);
  updatePositionFields(resolved.fen);
  $('positionNote').textContent = resolved.note;
  state.uncertain = [];
  renderBoard();
  status('Analyzing ' + ($('turnSelect').value === 'w' ? 'White' : 'Black') + ' to move…', 'busy');
  $('moveTitle').textContent = 'Thinking…';
  $('moveDescription').textContent = '';
  let result;
  try { result = await api.analyse({ fen: resolved.fen, milliseconds: Number($('thinkTime').value), count: Number($('moveCount').value) }); }
  catch (error) { if (token !== state.search) return; throw error; }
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
  if (detected.rect.aligned) {
    const rect = { x: detected.rect.x + offsetX, y: detected.rect.y + offsetY, width: detected.rect.width, height: detected.rect.height };
    if (Object.entries(rect).some(([k,v]) => state.region[k] !== v)) {
      state.region = { ...state.region, ...rect }; saveSettings();
    }
  }
  state.squares = detected.squares; state.uncertain = detected.uncertain;
  const crop = $('capturedBoard');
  crop.width = Math.round(detected.rect.width); crop.height = Math.round(detected.rect.height);
  crop.getContext('2d').drawImage(image, detected.rect.x, detected.rect.y, detected.rect.width, detected.rect.height, 0, 0, crop.width, crop.height);
  $('showCaptureButton').hidden = false;
  showCapture(false);
  renderBoard();
}
// Keep exactly one speculative rook landing, not a general rewind buffer. The
// legally matched pre-rook position is the only alternate anchor. Never roll
// back a legitimate successor, infer castling rights, or choose ambiguous lines.
function castleBackupFor(resolved, previousFen, ttl) {
  if (!resolved.castleIntermediate || !resolved.moves?.length) return null;
  const rookSan = resolved.moves.at(-1), castle = /f[18][+#]?$/.test(rookSan) ? 'O-O' : /d[18][+#]?$/.test(rookSan) ? 'O-O-O' : null;
  if (!castle) return null;
  const anchored = !!resolved.castleBaseFen;
  return {fen:resolved.castleBaseFen || previousFen, afterFen:resolved.fen, castle,
    prefix:anchored ? [] : resolved.moves.slice(0,-1),
    historyLength:state.moves.length + (anchored ? resolved.moves.length - 1 : 0), expires:performance.now() + ttl};
}
async function recoverCastle(resolved, backup, previousFen, squares) {
  if (!resolved.unmatched || resolved.ambiguous || !backup || backup.afterFen !== previousFen ||
      backup.historyLength > state.moves.length || performance.now() >= backup.expires) return null;
  const earlier = await api.position({squares, previousFen:backup.fen, tracking:true});
  const moves = earlier.moves, n = backup.prefix.length;
  if (!moves || (moves.length !== n + 1 && moves.length !== n + 2) ||
      !backup.prefix.every((m,i) => m === moves[i]) || moves[n].replace(/[+#]$/, '') !== backup.castle) return null;
  return earlier;
}
// A fresh capture can arrive while a piece is sliding. Retry once using the
// same saved rectangle; no indefinite capture loop and no further screen read
// for imported fixtures, a reoriented saved image, or a displayed PV.
async function processFrame(frame, retryAllowed = false) {
  const prior = state.source === 'sample' ? null : state.previousFen;
  const turn = prior || state.stateEdited ? $('turnSelect').value : state.player;
  invalidateResult(); renderBoard(); status('Reading the board…', 'busy');
  let read, resolved, issue, rewindTo;
  for (let attempt = 0; attempt < (retryAllowed ? 2 : 1); attempt++) {
    read = null; resolved = null; issue = ''; rewindTo = null;
    try {
      if (attempt) {
        await new Promise(resolve => setTimeout(resolve, 220));
        frame = await api.capture($('displaySelect').value, state.region);
        if (frame.displayId !== state.region.displayId || frame.width !== state.region.frameWidth || frame.height !== state.region.frameHeight)
          throw new Error('Screen size changed. Select the board area again.');
      }
      read = await readFrame(frame);
      const {squares, uncertain, rect} = read.detected;
      if (!rect.aligned) issue = 'Board edges are unclear. Keep all 64 squares visible or select the area again.';
      else if (uncertain.length) issue = 'Review the orange squares against Show capture, then analyze the board.';
      else {
        resolved = await api.position({squares, turn, previousFen:prior, tracking:!!prior && !state.stateEdited,
          overrideState:state.stateEdited, ep:state.stateEdited ? $('epSquare').value.trim() || '-' : '-',
          castling:state.stateEdited ? [...document.querySelectorAll('.castling input:checked')].map(x => x.value).join('') || '-' : '-'});
        if (resolved.unmatched && state.castleBackup) {
          const earlier = await recoverCastle(resolved, state.castleBackup, prior, squares);
          if (earlier) { resolved = earlier; rewindTo = state.castleBackup.historyLength; }
        }
        if (resolved.unmatched) issue = resolved.note || 'No legal continuation matches. Check side to move and castling rights, then analyze to start a new position.';
      }
    } catch (error) { issue = error.message; }
    if (!issue && !(resolved?.castleIntermediate && retryAllowed && attempt === 0)) break;
    if (retryAllowed && attempt === 0) status('Checking a second frame…', 'busy');
  }
  if (!read) throw new Error(issue || 'No board captured.');
  state.captureReview = !!issue;
  displayFrame(read);
  if (issue) {
    $('moveTitle').textContent = 'Check the board';
    $('moveDescription').textContent = issue;
    $('fenInput').value = ''; state.confirmed = null;
    $('positionNote').textContent = 'Showing an unverified capture. Check the pieces and whose turn it is; for a different game use Reset then Capture.';
    status(issue, 'error');
    return;
  }
  if (rewindTo !== null) state.moves.length = rewindTo;
  if (resolved.fen !== prior) state.castleBackup = castleBackupFor(resolved, prior, 15000);
  if (!resolved.moves) state.moves = [];
  else state.moves.push(...resolved.moves);
  await analyzeResolved(resolved);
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
  const cleanup = await Promise.allSettled([api.cancel(), api.watch(null), setPinned(!!state.pinBeforeLive)]);
  liveControls();
  const failure = cleanup.find(x => x.status === 'rejected');
  status(failure ? 'Stopped. ' + (failure.reason.message || failure.reason) : message, error || failure ? 'error' : '');
}
async function startLive() {
  if (study) return;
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
      pending: null, misses: 0, seen: false, castleBackup:validBase ? state.castleBackup : null };
    if (!validBase) { invalidateResult(); state.moves = []; state.squares = null; showCapture(false); $('showCaptureButton').hidden = true; }
    $('positionDetails').open = false;
    status('Live · waiting for a stable board');
    state.timer = setTimeout(() => beginWatching(session, tracker), 100);
  } catch (error) {
    state.live = false; releaseStream(); await api.watch(null).catch(() => {});
    status(error.message, 'error'); $('moveDescription').textContent = error.message;
  }
  finally { setBusy(false); liveControls(); }
}
function liveIssue(tracker, message) {
  tracker.pending = null; tracker.pendingResult = null;
  if (++tracker.misses < 2) return;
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
    // Require two matching observations for any change; a rook may animate before its king.
    if (key !== tracker.accepted && tracker.pending !== key) {
      tracker.pending = key; tracker.pendingAt = performance.now(); tracker.pendingResult = null;
      return;
    }
    let resolved = (tracker.pending === key && tracker.pendingResult) || await api.position({ squares, turn: state.stateEdited ? $('turnSelect').value : state.player,
      previousFen: tracker.base, tracking: true, overrideState: state.stateEdited,
      castling: [...document.querySelectorAll('.castling input:checked')].map(x => x.value).join('') || '-',
      ep: $('epSquare').value.trim() || '-' });
    if (!valid()) return;
    if (resolved.unmatched && tracker.castleBackup) {
      const earlier = await recoverCastle(resolved, tracker.castleBackup, tracker.base, squares);
      if (!valid()) return;
      if (earlier) { state.moves.length = tracker.castleBackup.historyLength; resolved = earlier; }
    }
    if (resolved.unmatched) {
      liveIssue(tracker, resolved.note || 'Move sequence unclear. Stop live and capture again to resync.'); return;
    }
    if (resolved.castleIntermediate && tracker.pending === key && performance.now() - tracker.pendingAt < 480) {
      tracker.pendingResult = resolved; return;
    }
    if (key !== tracker.accepted) tracker.castleBackup = state.castleBackup = castleBackupFor(resolved, tracker.base, 1800);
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
  if (show && state.ply) setPly(0); // Original screenshot is never a hypothetical position.
  $('capturedBoard').hidden = !show;
  $('board').inert = show;
  $('moveArrow').hidden = show;
  $('showCaptureButton').textContent = show ? 'Show detected pieces' : 'Show capture';
  $('showCaptureButton').setAttribute('aria-pressed', String(show));
}
$('showCaptureButton').addEventListener('click', () => showCapture($('capturedBoard').hidden));

async function capture(selectNew = false) {
  if (study) return;
  await work(async () => {
    if (!state.templates) throw new Error('Piece references have not loaded. Run setup and restart the app.');
    invalidateResult(); renderBoard();
    status('Capturing your screen…', 'busy');
    const frame = await api.capture($('displaySelect').value, selectNew ? null : state.region);
    if (selectNew || !state.region || state.region.displayId !== frame.displayId || state.region.frameWidth !== frame.width || state.region.frameHeight !== frame.height) {
      await openSelection(frame, true); return;
    }
    await processFrame(frame, true);
  });
}

async function openSelection(frame, freshCapture = false) {
  state.selectionFrame = frame; state.selectionCanRetry = freshCapture;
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
  state.previousFen = null; state.castleBackup = null; state.stateEdited = false;
  saveSettings(); $('selectionDialog').close();
  const frame = state.selectionFrame;
  state.selectionFrame = null; selectionImage = null;
  $('selectionCanvas').width = 1;
  state.moves = []; state.tileCache = [];
  if (state.startAfterSelection) {
    state.startAfterSelection = false;
    state.squares = null; state.lastFrame = null;
    startLive();
  } else work(() => processFrame(frame, state.selectionCanRetry));
});

function openPieceEditor(square) {
  if (!state.squares || state.busy || state.live || state.ply || study) return;
  editSquare = square; $('pieceHeading').textContent = `Piece on ${square}`; $('pieceDialog').showModal();
}
function setPiece(piece) {
  if (!editSquare || state.ply) return;
  state.squares[editSquare] = piece;
  state.uncertain = state.uncertain.filter(s => s !== editSquare);
  state.source = 'edited'; state.moves = [];
  invalidateResult(); renderBoard(); $('pieceDialog').close();
  status('Board edited. Check the side to move, then click Analyze board.');
}
for (const key of BoardVision.KEYS) {
  const button = document.createElement('button'), image = document.createElement('img');
  const name = `${key[0] === 'w' ? 'White' : 'Black'} ${({ p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' })[key[1]]}`;
  image.src = `../assets/diagram/${key}.svg`; image.alt = name; button.title = name; button.setAttribute('aria-label', name);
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
  if (state.player !== color && state.source === 'capture') { state.previousFen = null; state.confirmed = null; state.tileCache = []; }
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
  if (state.source === 'capture') { state.previousFen = null; state.confirmed = null; state.tileCache = []; }
  invalidateResult(); renderBoard(); saveSettings();
  if (state.source === 'capture' && state.lastFrame && state.region) work(() => processFrame(state.lastFrame));
});
$('thinkTime').addEventListener('change', () => { saveSettings(); if (state.move) work(analyzeCurrent); });
for (const element of [$('turnSelect'), $('epSquare'), ...document.querySelectorAll('.castling input')]) {
  element.addEventListener('change', () => { state.stateEdited = true; invalidateResult(); renderBoard(); status('Position details changed. Click Analyze board to update the suggestion.'); });
}
$('clearButton').addEventListener('click', () => {
  forgetGame();
  state.moves = []; state.squares = null; state.previousFen = null; state.lastFrame = null; state.source = null; state.uncertain = []; state.stateEdited = false;
  state.confirmed = null; state.castleBackup = null; state.captureReview = false; state.tileCache = [];
  $('turnSelect').value = state.player; $('fenInput').value = ''; $('epSquare').value = '-';
  for (const box of document.querySelectorAll('.castling input')) box.checked = false;
  $('positionNote').textContent = 'Screenshots and analysis stay on this computer.';
  showCapture(false); $('showCaptureButton').hidden = true;
  setBusy(false); invalidateResult(); renderBoard(); status('Position reset. Your selected board area is saved.');
});
async function loadAndAnalyze(fen, source = 'fen') {
  if (study) return;
  const position = await api.loadFen(fen);
  window.gameReport?.position(position.fen, position.notes);
  state.moves = [];
  state.castleBackup = null; state.captureReview = false; state.squares = position.squares; state.previousFen = position.fen; state.source = source; state.uncertain = [];
  showCapture(false); $('showCaptureButton').hidden = true;
  updatePositionFields(position.fen); invalidateResult(); renderBoard(); await analyzeCurrent();
}
$('loadFenButton').addEventListener('click', () => work(() => loadAndAnalyze($('fenInput').value)));
$('testPositionButton').addEventListener('click', () => work(() => loadAndAnalyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'sample')));

function gamePosition() { return gamePly ? study.moves[gamePly-1].fen : study.startFen; }
function formatGameMove(move) { return move.moveNumber + (move.color === 'w' ? '. ' : '... ') + move.san; }
function forgetGame() {
  if (study) api.closeStudy(study.studyId).catch(()=>{});
  study = null; gamePly = 0; window.gameReport?.reset(null);
  $('pgnStudy').hidden = true; $('pgnJump').replaceChildren(); $('pgnStatus').textContent = '';
  $('fenInput').readOnly = false;
}
function showGamePly(index) {
  if (!study || !Number.isInteger(index) || index < 0 || index > study.moves.length) return;
  gamePly = index; window.gameReport?.select(index);
  // A new game position always supersedes any pending or previewed engine line.
  if (state.busy) api.cancel().catch(()=>{});
  invalidateResult();
  const fen = gamePosition(), move = index ? study.moves[index-1] : null;
  state.source = 'pgn'; state.previousFen = fen; state.squares = squaresForPreview(fen);
  state.uncertain = []; state.moves = []; state.captureReview = false; state.castleBackup = null;
  state.lastFrame = null; state.tileCache = []; state.confirmed = null;
  updatePositionFields(fen); showCapture(false); $('showCaptureButton').hidden = true;
  $('positionNote').textContent = 'Exact position from the recorded game.';
  $('pgnStatus').textContent = (move ? 'After ' + formatGameMove(move) : 'Starting position') + ' | Ply ' + index + ' of ' + study.moves.length + ' | Result: ' + study.result;
  $('moveTitle').textContent = 'Ready to analyze';
  $('moveDescription').textContent = 'Analyze this recorded position to compare alternatives.';
  renderBoard(); setBusy(state.busy); status('Game review. Navigate the played moves or analyze this position.');
}
function openGame(parsed) {
  study = parsed; window.gameReport?.reset(parsed);
  const options = document.createDocumentFragment();
  for (let i=0;i<=parsed.moves.length;i++) {
    const opt = document.createElement('option'); opt.value = i;
    opt.textContent = i ? formatGameMove(parsed.moves[i-1]) : 'Starting position';
    options.append(opt);
  }
  $('pgnJump').replaceChildren(options); $('pgnStudy').hidden = false;
  showGamePly(0); $('pgnJump').focus();
}
$('emptyImport').addEventListener('click', () => $('pgnOpen').click());
$('emptyFen').addEventListener('click', () => {
  if (state.live || state.busy || study) return;
  $('positionDetails').open = true; $('fenInput').focus(); $('fenInput').select();
});
$('pgnOpen').addEventListener('click', () => {
  if (state.live || state.busy || importing) return;
  resetPgnDialog(); $('pgnDialog').showModal(); $('pgnInput').focus();
});
function resetPgnDialog() {
  fileRead++; $('pgnInput').value = ''; $('pgnFile').value = ''; $('pgnError').textContent = '';
  $('pgnImport').disabled = false; $('pgnFile').disabled = false; $('pgnInput').disabled = false;
}
$('pgnDialog').addEventListener('close', () => { if (!$('pgnDialog').open) resetPgnDialog(); });
$('pgnCancel').addEventListener('click', () => $('pgnDialog').close());
$('pgnFile').addEventListener('change', async () => {
  const file = $('pgnFile').files[0], read = ++fileRead;
  if (!file) return;
  $('pgnImport').disabled = true; $('pgnError').textContent = '';
  try {
    if (file.size > 256*1024) throw Error();
    const text = new TextDecoder('utf-8', { fatal:true }).decode(await file.arrayBuffer());
    if (fileRead === read && $('pgnDialog').open) $('pgnInput').value = text;
  } catch {
    if (fileRead === read) { $('pgnInput').value = ''; $('pgnError').textContent = 'Choose a UTF-8 PGN file of 256 KiB or less.'; }
  } finally { if (fileRead === read) $('pgnImport').disabled = false; }
});
$('pgnImport').addEventListener('click', async () => {
  if (importing || state.busy || state.live) return;
  importing = true; const read = ++fileRead;
  $('pgnImport').disabled = $('pgnInput').disabled = $('pgnFile').disabled = true;
  $('pgnError').textContent = '';
  try {
    const text = $('pgnInput').value;
    if (text.length > 262144 || new TextEncoder().encode(text).length > 262144) throw new Error('Choose a PGN of 256 KiB or less.');
    const parsed = await api.importPgn(text);
    if (read !== fileRead || !$('pgnDialog').open) return;
    // Commit the accepted result as one renderer action; a modal closed while
    // parsing must never displace the active main-process study.
    const activation = api.activateStudy(parsed.studyId);
    $('pgnDialog').close(); openGame(parsed);
    try { await activation; } catch (error) { if (study?.studyId === parsed.studyId) status(error.message, 'error'); }
  } catch (error) {
    if (read === fileRead && $('pgnDialog').open) $('pgnError').textContent = error.message;
  } finally {
    importing = false; updateStudyControls();
    $('pgnImport').disabled = $('pgnInput').disabled = $('pgnFile').disabled = false;
  }
});
$('pgnStart').onclick = () => showGamePly(0);
$('pgnPrevious').onclick = () => showGamePly(gamePly-1);
$('pgnNext').onclick = () => showGamePly(gamePly+1);
$('pgnEnd').onclick = () => study && showGamePly(study.moves.length);
$('pgnJump').onchange = () => showGamePly(Number($('pgnJump').value));
$('pgnClose').onclick = () => {
  if (!study) return;
  showGamePly(gamePly); forgetGame(); state.source = 'fen';
  invalidateResult(); renderBoard(); setBusy(state.busy);
  $('positionNote').textContent = 'Position kept from closed game.';
  status('Game closed. The selected position is available for individual study.'); $('pgnOpen').focus();
};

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
    try {
      const images = await Promise.all(BoardVision.KEYS.map(async key => [key, pixels(await imageFromUrl(`../assets/pieces/${key}.png`))]));
      state.templates = BoardVision.prepareTemplates(Object.fromEntries(images));
    } catch { state.templates = null; }
    invalidateResult(); renderBoard();
    status(state.templates ? 'Ready: use Capture or Start live' : 'Ready for FEN study. To enable screen capture, run npm run setup, then restart.');
  } catch (error) { status(`Setup needed: ${error.message}`, 'error'); }
  finally { setBusy(false); }
}
init();
