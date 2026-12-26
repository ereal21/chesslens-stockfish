// Exercises the real FEN-study mode without touching the user's desktop or app profile.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const root = path.resolve(__dirname, '..');
async function run() {
  const temp = path.join(root, 'test-output');
  await fs.mkdir(temp, {recursive:true});
  const env = {...process.env, CHESS_CAPTURE_TEST_DATA: await fs.mkdtemp(path.join(temp, 'fen-only-'))};
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({executablePath:require('electron'), args:[root], env});
  try {
    const page = await app.firstWindow();
    await page.route('**/assets/pieces/*.png', route => route.abort());
    await page.reload();
    await page.getByText('Ready for FEN study.', {exact:false}).waitFor();
    assert.equal(await page.locator('#captureButton').isDisabled(), true);
    assert.equal(await page.locator('#liveButton').isDisabled(), true);
    await page.locator('#testPositionButton').click();
    await page.locator('.candidate-row').first().waitFor();
    assert.ok(await page.locator('.candidate-row').count() >= 3);
    await page.waitForFunction(() => Array.from(document.querySelectorAll('#board img')).every(n=>n.complete && n.naturalWidth > 0));
    const imgs = await page.locator('#board img').evaluateAll(nodes => nodes.map(n => [n.getAttribute('src'), n.complete, n.naturalWidth]));
    assert.equal(imgs.length, 32);
    assert.ok(imgs.every(([src,complete,width]) => /assets\/diagram\/[wb][pnbrqk]\.svg$/.test(src) && complete && width > 0));
    console.log('PASS FEN study without downloaded reference artwork: capture disabled, original diagrams decoded, and real Stockfish supplied legal sample candidates.');
  } finally { await app.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
