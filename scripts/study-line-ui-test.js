// Desktop-free Electron integration check: enter a synthetic FEN and use the real bundled engine.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Chess } = require('chess.js');
const root = path.resolve(__dirname, '..');

async function run() {
  const output = path.join(root, 'test-output');
  await fs.mkdir(output, { recursive: true });
  const env = { ...process.env, CHESS_CAPTURE_TEST_DATA: await fs.mkdtemp(path.join(output, 'study-ui-')) };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: env.CHESS_CAPTURE_EXE || require('electron'),
    args: env.CHESS_CAPTURE_EXE ? [] : [root], env });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const game = new Chess();
    const baseFen = game.fen();
    const loadFen = async fen => {
      await page.locator('#fenInput').fill(fen);
      await page.locator('#loadFenButton').click();
      await page.waitForFunction(f => state.move?.fen === f && !state.busy &&
        document.querySelectorAll('.candidate-row').length === 8, fen);
    };
    const placement = async () => {
      const pairs = await page.locator('#board [data-square]').evaluateAll(cells => cells
        .map(cell => [cell.dataset.square, cell.querySelector('img')?.alt]).filter(([, p]) => !!p));
      assert.equal(await page.locator('#board [data-square]').count(), 64);
      return Object.fromEntries(pairs);
    };
    const boardPieces = b => Object.fromEntries(b.board().flat().filter(Boolean).map(p => [p.square,p.color+p.type]));
    const palette = async () => {
      const groups = await page.locator('#moveArrow g[data-rank]').evaluateAll(nodes => nodes.map(n =>
        [Number(n.dataset.rank),getComputedStyle(n).color]).sort((a,b) => a[0]-b[0]));
      assert.deepEqual(groups.map(([r]) => r), [1,2,3,4,5]);
      assert.equal(new Set(groups.map(([,c]) => c)).size, 5);
      return groups;
    };
    await page.locator('#captureButton:enabled').waitFor();
    await page.locator('#positionDetails').evaluate(el => { el.open = true; });
    await page.locator('#thinkTime').selectOption('1000');
    await page.locator('#moveCount').selectOption('8');
    await loadFen(baseFen);
    const initialColors = await palette();
    const row = page.locator('.candidate-row').nth(6);
    await row.click();
    assert.equal(await row.getAttribute('aria-pressed'),'true');
    assert.equal(await page.locator('#moveArrow g[data-rank]').count(),6);
    assert.equal(await page.locator('#moveArrow g[data-active=true]').getAttribute('data-rank'),'7');
    assert.deepEqual(await placement(), boardPieces(game));
    const steps = await page.evaluate(() => state.move.candidates[6].steps);
    assert.ok(steps.length >= 2, 'engine supplies at least the candidate and a reply for this opening');
    const board = new Chess(baseFen);
    const after = [];
    for (let i=0;i<2;i++) {
      const step = steps[i];
      const move = board.move(step.san);
      const expected = boardPieces(board);
      after.push(expected);
      await page.locator('#pvNext').click();
      assert.deepEqual(await placement(), expected);
      assert.equal(await page.locator('#board .move-to').getAttribute('data-square'), move.to);
      assert.equal(await page.locator('#fenInput').inputValue(),baseFen, 'preview does not edit the source position');
      assert.equal(await page.locator('#moveArrow g').count(),1);
    }
    await page.locator('#pvPrevious').click();
    assert.deepEqual(await placement(), after[0]);
    await page.locator('#pvSteps [data-ply="2"]').click();
    assert.deepEqual(await placement(), after[1]);
    await page.locator('#pvRoot').click();
    assert.deepEqual(await placement(), boardPieces(game));
    await page.locator('#pvNext').click();
    await page.locator('.candidate-row').nth(1).click();
    assert.deepEqual(await placement(), boardPieces(game), 'choosing another line starts at the same real board');
    assert.equal(await page.locator('#moveArrow g[data-active=true]').getAttribute('data-rank'),'2');
    game.move('e4');
    await loadFen(game.fen());
    assert.deepEqual(await palette(), initialColors, 'opponent and player share the same rank-to-color meaning');
    assert.deepEqual(await placement(), boardPieces(game));
    if (env.CHESS_CAPTURE_TEST_HIDDEN !== '1') await page.screenshot({path: path.join(output,'study-ranks.png')});
    await page.locator('#pvNext').click();
    await page.locator('#pvNext').click();
    if (env.CHESS_CAPTURE_TEST_HIDDEN !== '1') await page.screenshot({path:path.join(output,'study-continuation.png')});
    assert.deepEqual(errors,[]);
    console.log('PASS real Stockfish, five distinct rank colors on both turns; eight selectable moves; rank seven arrow; forward, back, jump, root, and branch switching without editing the source position.');
  } finally { await app.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
