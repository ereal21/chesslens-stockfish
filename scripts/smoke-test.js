const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { PNG } = require('pngjs');
const { Chess } = require('chess.js');
const { renderFixture } = require('../tests/fixture');
const root = path.resolve(__dirname, '..');

async function run() {
  await fs.mkdir(path.join(root, 'test-output'), { recursive: true });
  const userData = await fs.mkdtemp(path.join(root, 'test-output', 'profile-'));
  const env = { ...process.env, CHESS_CAPTURE_TEST_DATA: userData };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.CHESS_CAPTURE_EXE || require('electron'), args: process.env.CHESS_CAPTURE_EXE ? [] : [root], env });
  const errors = [];
  const useDesktop = process.env.CHESS_CAPTURE_TEST_NO_DESKTOP !== '1';
  try {
    const page = await app.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('#captureButton:enabled').waitFor();
    assert.match(await page.locator('#statusText').innerText(), /Ready/);
    await page.screenshot({ path: path.join(root, 'test-output', 'ready.png') });
    await page.locator('#positionDetails').evaluate(el => { el.open = true; });
    await page.locator('#thinkTime').selectOption('1000');
    await page.locator('#fenInput').fill('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1');
    await page.locator('#loadFenButton').click();
    await page.waitForFunction(() => document.getElementById('moveTitle').textContent.includes('#'));
    assert.match(await page.locator('#statusText').innerText(), /White to move/);
    console.log('PASS: FEN analysis, real Stockfish, mate-in-one display.');
    await page.locator('#blackButton').click();
    assert.equal(await page.locator('#orientation').inputValue(), 'b');
    await page.locator('#fenInput').fill('8/8/8/8/8/6k1/5q2/7K b - - 0 1');
    await page.locator('#loadFenButton').click();
    await page.waitForFunction(() => document.getElementById('moveTitle').textContent.includes('#'));
    assert.match(await page.locator('#statusText').innerText(), /Black to move/);
    console.log('PASS: Black selection, flipped preview, Black engine suggestion.');
    await page.locator('[data-square="a8"]').click();
    await page.getByRole('button', { name: 'White queen', exact: true }).click();
    assert.equal(await page.locator('[data-square="a8"] img').getAttribute('alt'), 'wq');
    assert.equal(await page.locator('#moveTitle').innerText(), 'Ready to analyze');
    console.log('PASS: Piece editor invalidates old suggestion.');

    await page.locator('#clearButton').click();
    await page.locator('#whiteButton').click();
    await page.locator('#positionDetails').evaluate(el => { el.open = false; });
    const fen = new Chess().fen();
    const fixture = renderFixture(fen, { size: 600 });
    const dataUrl = `data:image/png;base64,${PNG.sync.write(fixture.image).toString('base64')}`;
    const geometry = useDesktop ? await app.evaluate(async ({ BrowserWindow, screen }, imageUrl) => {
      const display = screen.getPrimaryDisplay();
      const size = Math.min(600, display.workArea.width - 100, display.workArea.height - 120);
      const fixtureWindow = new BrowserWindow({ x: display.workArea.x + 30, y: display.workArea.y + 30,
        width: size, height: size, frame: false, show: false, alwaysOnTop: true, focusable: false, backgroundColor: '#ebecd0', webPreferences: { sandbox: true } });
      global.testFixture = fixtureWindow;
      await fixtureWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<html><body style="margin:0;overflow:hidden"><img style="width:100vw;height:100vh;display:block" src="${imageUrl}"></body></html>`));
      fixtureWindow.showInactive();
      await new Promise(resolve => setTimeout(resolve, 500));
      return { bounds: fixtureWindow.getContentBounds(), displayBounds: display.bounds, id: String(display.id) };
    }, dataUrl) : { bounds: { x: 0, y: 0, width: 600, height: 600 }, displayBounds: { x: 0, y: 0, width: 600, height: 600 } };
    if (useDesktop) {
      await app.evaluate(({ BrowserWindow }) => {
        const mainWindow = BrowserWindow.getAllWindows().find(w => w !== global.testFixture);
        mainWindow.show(); mainWindow.focus();
      });
      await page.locator('#displaySelect').selectOption(geometry.id);
      await page.locator('#captureButton').click();
    } else {
      await page.evaluate(dataUrl => openSelection({ dataUrl, width: 600, height: 600, displayId: $('displaySelect').value }), dataUrl);
    }
    await page.locator('#selectionDialog').waitFor({ state: 'visible' });
    const canvas = page.locator('#selectionCanvas');
    const bounds = await canvas.boundingBox();
    const imageWidth = await canvas.evaluate(el => el.width);
    const imageHeight = await canvas.evaluate(el => el.height);
    const scaleX = imageWidth / geometry.displayBounds.width;
    const scaleY = imageHeight / geometry.displayBounds.height;
    const x = (geometry.bounds.x - geometry.displayBounds.x) * scaleX;
    const y = (geometry.bounds.y - geometry.displayBounds.y) * scaleY;
    const sizeX = geometry.bounds.width * scaleX, sizeY = geometry.bounds.height * scaleY;
    const start = { x: bounds.x + x * bounds.width / imageWidth, y: bounds.y + y * bounds.height / imageHeight };
    const end = { x: start.x + sizeX * bounds.width / imageWidth, y: start.y + sizeY * bounds.height / imageHeight };
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 }); await page.mouse.up();
    await page.screenshot({ path: path.join(root, 'test-output', 'selection.png') });
    await page.locator('#confirmSelection').click();
    await page.waitForFunction(() => !document.getElementById('captureButton').disabled && !document.getElementById('selectionDialog').open);
    assert.match(await page.locator('#statusText').innerText(), /White to move/, await page.locator('#statusText').innerText());
    assert.equal((await page.locator('#fenInput').inputValue()).split(' ')[0], fen.split(' ')[0]);
    await page.screenshot({ path: path.join(root, 'test-output', 'capture-result.png') });
    console.log(`PASS: ${useDesktop ? 'Real desktop capture' : 'Fixture image'} → drag board area → recognition → Stockfish → move arrow.`);

    if (useDesktop) {
      await page.locator('#captureButton').click();
      await page.waitForFunction(() => !document.getElementById('captureButton').disabled);
      assert.match(await page.locator('#statusText').innerText(), /White to move/);
      assert.equal(await page.locator('#selectionDialog').evaluate(el => el.open), false);
      console.log('PASS: One-click recapture reuses saved board area.');
    }
    assert.deepEqual(errors, []);
    console.log('PASS: No renderer errors.');
  } catch (error) {
    const page = app.windows()[0];
    if (page) {
      await page.screenshot({ path: path.join(root, 'test-output', 'failure.png') }).catch(() => {});
      console.error('Status:', await page.locator('#statusText').innerText().catch(() => 'unavailable'));
      const debug = await page.evaluate(() => {
        if (!state.lastFrame || !state.region) return null;
        const canvas = document.createElement('canvas'); canvas.width = state.region.width; canvas.height = state.region.height;
        const image = new Image(); image.src = state.lastFrame.dataUrl;
        return image.decode().then(() => {
          canvas.getContext('2d').drawImage(image, state.region.x, state.region.y, state.region.width, state.region.height, 0, 0, canvas.width, canvas.height);
          return { region: state.region, crop: canvas.toDataURL(), uncertain: state.uncertain };
        });
      }).catch(() => null);
      if (debug) {
        await fs.writeFile(path.join(root, 'test-output', 'selected-crop.png'), Buffer.from(debug.crop.split(',')[1], 'base64'));
        console.error('Capture region:', debug.region, 'Uncertain:', debug.uncertain);
      }
    }
    throw error;
  } finally { await app.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
