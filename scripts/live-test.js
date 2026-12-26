const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { PNG } = require('pngjs');
const { Chess } = require('chess.js');
const { renderFixture } = require('../tests/fixture');
const root = path.resolve(__dirname, '..');

async function run() {
  const output = path.join(root, 'test-output');
  await fs.mkdir(output, { recursive: true });
  const env = { ...process.env, CHESS_CAPTURE_TEST_DATA: await fs.mkdtemp(path.join(output, 'live-')) };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: env.CHESS_CAPTURE_EXE || require('electron'), args: env.CHESS_CAPTURE_EXE ? [] : [root], env });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const game = new Chess();
  async function display(fen) {
    const { image } = renderFixture(fen, { size: 504, orientation: 'b' });
    const dataUrl = 'data:image/png;base64,' + PNG.sync.write(image).toString('base64');
    await app.evaluate(async (_, url) => {
      await global.liveBoard.webContents.executeJavaScript('document.querySelector("img").src=' + JSON.stringify(url) + ';document.querySelector("img").decode()');
    }, dataUrl);
  }
  async function waitForPosition() {
    await page.waitForFunction(fen => state.move?.fen === fen, game.fen(), { timeout: 10000 });
    assert.equal(await page.locator('#turnSelect').inputValue(), game.turn());
    assert.equal(await page.locator('.candidate-row').count(), 8);
    assert.ok(await page.locator('.candidate-row').first().innerText().then(s => s.includes('Best')));
    const arrows = await page.locator('#moveArrow g').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).color));
    assert.equal(arrows.length, 5);
    assert.equal(new Set(arrows).size, 5);
    assert.equal(await page.locator('.workspace').evaluate(el => el.classList.contains('opponent-arrow')), game.turn() !== 'b');
  }
  try {
    await page.waitForFunction(() => state.templates && !state.busy);
    await page.locator('#blackButton').click();
    await page.locator('#moveCount').selectOption('8');
    const displayInfo = await app.evaluate(async ({ BrowserWindow, screen }) => {
      const area = screen.getPrimaryDisplay().workArea;
      const main = BrowserWindow.getAllWindows()[0];
      const b = new BrowserWindow({ frame:false, alwaysOnTop:true, focusable:false, show:false,
        x: area.x + 30, y: area.y + 35, width:504, height:504, webPreferences:{ sandbox:true } });
      global.liveBoard = b;
      await b.loadURL('data:text/html,' + encodeURIComponent('<body style="margin:0;background:#333"><img style="width:100%;height:100%"></body>'));
      b.setAlwaysOnTop(true, 'screen-saver');
      b.showInactive();
      main.setBounds({ x: area.x + 405, y: area.y + 15, width: 950, height: 735 });
      return { bounds: b.getContentBounds(), display: screen.getPrimaryDisplay() };
    });
    await display(game.fen());
    await page.waitForTimeout(500);
    await page.locator('#liveButton').click();
    await page.locator('#selectionDialog').waitFor({ state:'visible' });
    const box = await page.locator('#selectionCanvas').boundingBox();
    const d = displayInfo.display.bounds, b = displayInfo.bounds;
    const px = x => box.x + (x - d.x) * box.width / d.width;
    const py = y => box.y + (y - d.y) * box.height / d.height;
    await page.mouse.move(px(b.x), py(b.y)); await page.mouse.down();
    await page.mouse.move(px(b.x + b.width), py(b.y + b.height), { steps:8 }); await page.mouse.up();
    await page.locator('#confirmSelection').click();
    await waitForPosition();
    console.log('Capture mode:', await page.evaluate(() => state.video ? 'stream' : 'snapshots'));
    assert.equal(await page.locator('#liveButton').getAttribute('aria-pressed'), 'true');
    console.log('PASS real screen selection, automatic docking, Black orientation, White first, eight candidates');
    const row = page.locator('.candidate-row').nth(4);
    await row.click();
    assert.equal(await page.locator('#moveArrow g').count(), 5);
    assert.equal(await page.locator('#moveArrow g[data-active=true]').getAttribute('data-rank'), '5');
    assert.equal(await page.locator('#moveTitle').innerText(), await row.locator('span').nth(1).innerText());
    assert.ok(await page.evaluate(() => $('continuation').textContent.startsWith(state.move.candidates[4].san) && $('board').querySelector('.move-to').dataset.square === state.move.candidates[4].to));
    await page.waitForTimeout(1100);
    assert.equal(await row.getAttribute('aria-pressed'), 'true');
    console.log('PASS selected preview and continuation persist across idle polls');
    for (const move of ['e4', 'c5', 'Nf3']) {
      game.move(move);
      await display(game.fen());
      await waitForPosition();
      console.log('PASS live ' + move + ' → ' + game.turn() + ' to move');
    }
    await app.evaluate(() => global.liveBoard.webContents.executeJavaScript('document.querySelector("img").style.visibility="hidden"'));
    await page.waitForFunction(() => $('moveTitle').textContent === 'Waiting for board');
    assert.equal(await page.locator('.candidate-row').count(), 0);
    await app.evaluate(() => global.liveBoard.webContents.executeJavaScript('document.querySelector("img").style.visibility="visible"'));
    game.move('d6'); game.move('d4');
    await display(game.fen());
    await waitForPosition();
    assert.deepEqual(await page.evaluate(() => state.moves), ['e4', 'c5', 'Nf3', 'd6', 'd4']);
    console.log('PASS covered board suppresses stale moves and recovers after two plies');
    await page.screenshot({path:path.join(output,'live-result.png')});
    await page.locator('#liveButton').click();
    await page.waitForFunction(() => !state.live && !$('captureButton').disabled);
    const frozen = game.fen();
    game.move('cxd4');
    await display(game.fen());
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => state.move.fen), frozen);
    await page.locator('#moveCount').selectOption('12');
    await page.waitForFunction(() => state.move?.candidates.length === 12);
    await page.locator('#liveButton').click();
    await page.waitForFunction(fen => state.move?.fen === fen,game.fen());
    assert.equal(await page.locator('.candidate-row').count(),12);
    const rapid = ['Nxd4', 'Nf6', 'Nc3', 'a6', 'Be3', 'e5'];
    const observed = [];
    for (const move of rapid) {
      game.move(move);
      const start = Date.now();
      await display(game.fen());
      await page.waitForFunction(fen => state.previousFen === fen, game.fen(), { timeout: 3500 });
      observed.push(Date.now() - start);
    }
    assert.deepEqual(await page.evaluate(() => state.moves.slice(-6)), rapid);
    console.log('PASS six alternating moves, elapsed ms including fixture rendering:', observed);
    const timed = ['Nb3', 'Be6', 'f3', 'Be7', 'Qd2', 'O-O'];
    const frames = timed.map(move => {
      game.move(move);
      const { image } = renderFixture(game.fen(), { size:504, orientation:'b' });
      return 'data:image/png;base64,' + PNG.sync.write(image).toString('base64');
    });
    await app.evaluate(async (_, frames) => {
      const run = async urls => {
        const images = await Promise.all(urls.map(async url => {
          const img = new Image(); img.src = url; await img.decode(); return img;
        }));
        for (const img of images) {
          document.querySelector('img').src = img.src;
          await new Promise(resolve => setTimeout(resolve, 420));
        }
      };
      await global.liveBoard.webContents.executeJavaScript('(' + run.toString() + ')(' + JSON.stringify(frames) + ')');
    }, frames);
    await page.waitForFunction(fen => state.move?.fen === fen, game.fen(), { timeout: 6000 });
    assert.deepEqual(await page.evaluate(() => state.moves.slice(-6)), timed);
    console.log('PASS independent 420 ms per move sequence including castling, final suggestion matches latest board');
    await page.locator('#liveButton').click();
    console.log('PASS Stop freezes, 12 moves, resume detects capture');
    await page.waitForFunction(() => !state.live && !$('captureButton').disabled);
    await page.locator('#clearButton').click();
    await page.locator('#positionDetails').evaluate(el => { el.open = true; });
    await page.locator('#thinkTime').selectOption('2500');
    await page.locator('#positionDetails').evaluate(el => { el.open = false; });
    game.reset();
    await display(game.fen());
    await app.evaluate(({ BrowserWindow, screen }) => {
      const area = screen.getPrimaryDisplay().workArea;
      BrowserWindow.getAllWindows().find(w => w !== global.liveBoard).setBounds({x:area.x+area.width-415,y:area.y+5,width:410,height:Math.min(990,area.height-10)});
    });
    await page.locator('#liveButton').click();
    await page.waitForFunction(() => $('moveTitle').textContent === 'Thinking…');
    game.move('d4');
    await display(game.fen());
    await page.waitForFunction(fen => state.previousFen === fen,game.fen());
    await page.locator('#moveCount').selectOption('6');
    await page.waitForFunction(fen => state.move?.fen === fen && state.move.candidates.length === 6,game.fen());
    assert.equal(await page.locator('#turnSelect').inputValue(), 'b');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({path:path.join(output,'live-compact.png')});
    console.log('PASS narrow layout, superseded search, live move-count change');
    game.move('Nf6');
    await display(game.fen());
    await page.waitForFunction(fen => state.previousFen === fen && $('moveTitle').textContent === 'Thinking…',game.fen());
    await page.locator('#liveButton').click();
    await page.waitForFunction(() => !state.live && !$('captureButton').disabled);
    await page.waitForTimeout(600);
    assert.equal(await page.locator('.candidate-row').count(),0);
    console.log('PASS stop during a search discards the pending result');
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(await app.evaluate(({ BrowserWindow, screen }) => ({
      windows: BrowserWindow.getAllWindows().map(w => ({ bounds:w.getBounds(), visible:w.isVisible(), top:w.isAlwaysOnTop() })),
      displays: screen.getAllDisplays().map(d => ({ id:d.id, bounds:d.bounds, scale:d.scaleFactor }))
    })));
    console.error(await page.evaluate(() => ({ status: $('statusText').textContent, title:$('moveTitle').textContent, live:state.live, fen:state.previousFen, region:state.region, history:state.moves })), errors);
    throw error;
  } finally { await app.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
