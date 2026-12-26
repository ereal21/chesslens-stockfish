// Exercise live recognition with generated application-owned images, never the desktop.
// IPC hooks exist only in this isolated test instance; no user settings are touched.
const { _electron: electron } = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { PNG } = require('pngjs');
const { Chess } = require('chess.js');
const { renderFixture } = require('../tests/fixture');
const root = path.resolve(__dirname, '..');
const size = 368, offset = 12, dimension = size + 2*offset;
function url(fen) {
  const { image } = renderFixture(fen,{size,offset,noise:3,brightness:0.91});
  return 'data:image/png;base64,' + PNG.sync.write(image).toString('base64');
}
const blank = new PNG({width:dimension,height:dimension});
blank.data.fill(255);
const covered = 'data:image/png;base64,' + PNG.sync.write(blank).toString('base64');

async function run() {
  const out = path.join(root,'test-output');
  await fs.mkdir(out,{recursive:true});
  const env = {...process.env,CHESS_CAPTURE_TEST_DATA:await fs.mkdtemp(path.join(out,'study-capture-'))};
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({executablePath:env.CHESS_CAPTURE_EXE || require('electron'),
    args:env.CHESS_CAPTURE_EXE ? [] : [root],env});
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.locator('#captureButton:enabled').waitFor();
    const base = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 6 11';
    const game = new Chess(base);
    // Substitute both capture APIs BEFORE invoking live or manual capture.
    await app.evaluate(({ipcMain}, fixture) => {
      global.studyFixture = fixture;
      ipcMain.removeHandler('capture');
      ipcMain.handle('capture', (_, displayId) => ({ok:true,value:{
        displayId, width:fixture.dim, height:fixture.dim, dataUrl:global.studyFixture.image
      }}));
      ipcMain.removeHandler('watch');
      ipcMain.handle('watch', () => ({ok:true,value:null}));
    }, {image:url(base),dim:dimension});
    await page.evaluate(({size,offset,dimension}) => {
      Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async () => { throw Error('Fixture-only snapshots'); }});
      state.region = {displayId:$('displaySelect').value,x:offset,y:offset,width:size,height:size,frameWidth:dimension,frameHeight:dimension};
      if (!state.region.displayId) throw Error('Missing fixture display id');
    }, {size,offset,dimension});
    const frame = async image => app.evaluate((_, image) => { global.studyFixture.image = image; },image);
    const wait = async fen => page.waitForFunction(f => state.previousFen === f && !!state.move && state.move.fen === f, fen, {timeout:8000});
    await page.locator('#positionDetails').evaluate(el => {el.open = true});
    await page.locator('#thinkTime').selectOption('100');
    await page.locator('#fenInput').fill(base);
    await page.locator('#loadFenButton').click();
    await wait(base);
    await page.locator('#liveButton').click();
    await page.waitForFunction(() => state.live && !state.busy);
    const partial = new Chess(base); partial.move('Rf1');
    // Simulate an unusually long rook-first animation: tracked as a legal rook move
    // after the hold; the completed castle must supersede it rather than be lost.
    await frame(url(partial.fen()));
    await wait(partial.fen());
    game.move('O-O');
    await frame(url(game.fen()));
    await wait(game.fen());
    assert.deepEqual(await page.evaluate(() => state.moves),['O-O']);
    // Several unusable screenshot frames must clear the displayed candidate,
    // but not permanently lose the saved board area or confirmed position.
    await frame(covered);
    await page.waitForFunction(() => $('moveTitle').textContent === 'Waiting for board');
    assert.equal(await page.locator('.candidate-row').count(),0);
    game.move('O-O-O'); game.move('Ra8+');
    await frame(url(game.fen()));
    await wait(game.fen());
    assert.deepEqual(await page.evaluate(() => state.moves),['O-O','O-O-O','Ra8+']);
    await page.locator('#liveButton').click();
    await page.waitForFunction(() => !state.live && !state.busy);
    // The final castle and the opponent's reply can also arrive together.
    await frame(url(base));
    await page.locator('#positionDetails').evaluate(el => {el.open = true});
    await page.locator('#fenInput').fill(base);
    await page.locator('#loadFenButton').click();
    await wait(base);
    await page.locator('#liveButton').click();
    await page.waitForFunction(() => state.live && !state.busy);
    await frame(url(partial.fen()));
    await wait(partial.fen());
    const paired = new Chess(base); paired.move('O-O'); paired.move('O-O-O');
    await frame(url(paired.fen()));
    await wait(paired.fen());
    assert.deepEqual(await page.evaluate(() => state.moves),['O-O','O-O-O']);
    await page.locator('#liveButton').click();
    await page.waitForFunction(() => !state.live && !state.busy);
    assert.deepEqual(errors,[]);
    console.log('PASS synthetic live fallback: rook-first animation reclassified as O-O; obscured frames remove stale arrows; skipped opposite castle + reply and delayed castle + reply recover automatically.');
  } finally {await app.close();}
}
run().catch(e => {console.error(e);process.exitCode=1;});
