const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Chess } = require('chess.js');
const root = path.resolve(__dirname, '..');

async function run() {
  await fs.mkdir(path.join(root, 'test-output'), { recursive: true });
  const profile = await fs.mkdtemp(path.join(root, 'test-output', 'vision-profile-'));
  const env = { ...process.env, CHESS_CAPTURE_TEST_DATA: profile };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: process.env.CHESS_CAPTURE_EXE || require('electron'), args: process.env.CHESS_CAPTURE_EXE ? [] : [root], env });
  const errors = [];
  try {
    const page = await app.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForFunction(() => state.templates && !state.busy);
    await page.locator('#positionDetails').evaluate(el => { el.open = true; });
    await page.locator('#thinkTime').selectOption('1000');
    await page.locator('#positionDetails').evaluate(el => { el.open = false; });
    const game = new Chess();
    for (const move of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3']) game.move(move);
    const scenarios = [
      { name: 'landscape screenshot / loose crop', width: 2560, height: 1440, x: 685, y: 375, size: 641.5, pieceScale: 1, orientation: 'w', opening: true },
      { name: 'portrait screenshot / smaller pieces / Black', width: 1080, height: 1920, x: 170, y: 550, size: 683.25, pieceScale: 0.92, orientation: 'b', opening: false },
      { name: '4K screenshot / larger pieces / JPEG noise', width: 3840, height: 2160, x: 1200, y: 650, size: 811.5, pieceScale: 1.06, orientation: 'w', opening: false, jpeg: true }
    ];
    for (const scenario of scenarios) {
      await page.locator('#clearButton').click();
      await page.locator(scenario.orientation === 'w' ? '#whiteButton' : '#blackButton').click();
      const board = scenario.opening ? new Chess() : game;
      const pieces = board.board().flat().filter(Boolean);
      await page.evaluate(async ({ scenario, pieces }) => {
        // Chromium independently renders fractional-size pieces, coordinates and highlights.
        const canvas = document.createElement('canvas'); canvas.width = scenario.width; canvas.height = scenario.height;
        const context = canvas.getContext('2d');
        context.fillStyle = '#292925'; context.fillRect(0, 0, canvas.width, canvas.height);
        const refs = Object.fromEntries(await Promise.all(BoardVision.KEYS.map(async key => [key, await imageFromUrl(`../assets/pieces/${key}.png`)])));
        const cell = scenario.size / 8;
        for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
          const square = scenario.orientation === 'w' ? 'abcdefgh'[col] + (8 - row) : 'hgfedcba'[col] + (row + 1);
          const x = scenario.x + col * cell, y = scenario.y + row * cell;
          context.fillStyle = ['b3', 'a4'].includes(square) ? '#baca44' : (row + col) % 2 ? '#779556' : '#ebeCD0';
          context.fillRect(x, y, cell, cell);
          context.fillStyle = (row + col) % 2 ? '#ebecd0' : '#779556';
          context.font = `600 ${cell * 0.18}px Arial`; context.textBaseline = 'top';
          if (col === 0) context.fillText(square[1], x + cell * 0.045, y + cell * 0.035);
          context.textBaseline = 'bottom'; context.textAlign = 'right';
          if (row === 7) context.fillText(square[0], x + cell * 0.96, y + cell * 0.97);
          context.textAlign = 'left';
          const piece = pieces.find(p => p.square === square);
          if (piece) {
            const size = cell * scenario.pieceScale;
            context.drawImage(refs[piece.color + piece.type], x + (cell - size) / 2, y + (cell - size) / 2, size, size);
          }
        }
        const frame = { width: canvas.width, height: canvas.height, displayId: $('displaySelect').value,
          dataUrl: canvas.toDataURL(scenario.jpeg ? 'image/jpeg' : 'image/png', 0.85) };
        await openSelection(frame);
      }, { scenario, pieces });
      const bounds = await page.locator('#selectionCanvas').boundingBox();
      assert.ok(Math.abs(bounds.width / bounds.height - scenario.width / scenario.height) < 0.002, 'Selection image must preserve its aspect ratio.');
      const margin = 12;
      const x1 = bounds.x + (scenario.x - margin) * bounds.width / scenario.width;
      const y1 = bounds.y + (scenario.y - margin) * bounds.height / scenario.height;
      const x2 = bounds.x + (scenario.x + scenario.size + margin) * bounds.width / scenario.width;
      const y2 = bounds.y + (scenario.y + scenario.size + margin) * bounds.height / scenario.height;
      await page.mouse.move(x1, y1); await page.mouse.down();
      await page.mouse.move(x2, y2, { steps: 8 }); await page.mouse.up();
      assert.match(await page.locator('#selectionInfo').innerText(), /aligned automatically/);
      const selected = await page.evaluate(() => selectionRect);
      assert.ok(Math.abs(selected.x - scenario.x) < 2 && Math.abs(selected.y - scenario.y) < 2);
      assert.ok(Math.abs(selected.width - scenario.size) < 2 && Math.abs(selected.height - scenario.size) < 2);
      await page.locator('#confirmSelection').click();
      await page.waitForFunction(() => !state.busy && !document.getElementById('selectionDialog').open);
      const actual = await page.evaluate(() => ({ squares: state.squares, uncertain: state.uncertain, fen: $('fenInput').value, status: $('statusText').textContent }));
      assert.deepEqual(actual.uncertain, [], `${scenario.name}: ${JSON.stringify(actual)}`);
      assert.equal(actual.fen.split(' ')[0], board.fen().split(' ')[0], actual.status);
      await page.locator('#showCaptureButton').click();
      assert.equal(await page.locator('#capturedBoard').isVisible(), true);
      await page.locator('#showCaptureButton').click();
      assert.equal(await page.locator('#capturedBoard').isVisible(), false);
      console.log(`PASS: ${scenario.name} — 64/64 squares, grid snapping, engine analysis, original capture comparison.`);
    }
    await page.screenshot({ path: path.join(root, 'test-output', 'improved-recognition.png') });
    assert.deepEqual(errors, []);
  } catch (error) {
    const page = app.windows()[0];
    if (page) {
      await page.screenshot({ path: path.join(root, 'test-output', 'recognition-failure.png') }).catch(() => {});
      console.error(await page.locator('#statusText').innerText());
    }
    throw error;
  } finally { await app.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
