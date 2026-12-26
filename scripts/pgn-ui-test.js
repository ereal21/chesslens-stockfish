// Real Electron/Stockfish integration, synthetic games only. Never capture the desktop.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { _electron: electron } = require('playwright-core');
const { Chess } = require('chess.js');

const root = path.resolve(__dirname, '..');
const initial = new Chess().fen();
const ep = 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3';
const afterEp = 'rnbqkbnr/1pp1pppp/p2P4/8/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3';
const castleStart = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
const blackStart = '7k/8/8/8/8/8/1p6/7K b - - 0 35';
const setup = (fen, text) => '[SetUp "1"]\n[FEN "' + fen + '"]\n\n' + text;
const sample = '[Event "Synthetic UI fixture"]\n\n1. e4 {book} a6 (1... e5 2. Nf3) 2. e5 d5 $1 3. exd6 cxd6 4. Nf3 Nf6 5. Be2 g6 6. O-O Bg7 7. d3 O-O *';

async function run() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'chesslens-pgn-smoke-'));
  const env = { ...process.env, CHESS_CAPTURE_TEST_DATA: temp, CHESS_CAPTURE_TEST_HIDDEN: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: env.CHESS_CAPTURE_EXE || require('electron'),
    args: env.CHESS_CAPTURE_EXE ? [] : [root], env });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(20000);
    const el = id => page.locator('#' + id);
    const board = async () => Object.fromEntries(await page.locator('#board [data-square]').evaluateAll(cells => cells
      .map(cell => [cell.dataset.square, cell.querySelector('img')?.alt]).filter(([, p]) => p)));
    const expectedPieces = fen => Object.fromEntries(new Chess(fen).board().flat().filter(Boolean)
      .map(p => [p.square, p.color + p.type]));
    const at = async fen => {
      await page.waitForFunction(f => document.querySelector('#fenInput').value === f, fen);
      assert.deepEqual(await board(), expectedPieces(fen), 'rendered piece placement matches the selected FEN' + ': ' + fen);
    };
    const dialog = async () => { await el('pgnOpen').click(); await el('pgnDialog').waitFor({state:'visible'}); };
    const paste = async text => { await dialog(); await el('pgnInput').fill(text); await el('pgnImport').click();
      await el('pgnDialog').waitFor({state:'hidden'}); };
    const jump = async index => { await el('pgnJump').selectOption({index}); };
    const analyze = async fen => {
      await el('analyzeButton').click();
      await page.waitForFunction(f => state.move?.fen === f && !state.busy &&
        document.querySelectorAll('.candidate-row').length >= 2, fen);
    };

    // Loading the app or navigating a PGN must never request a screen frame.
    await app.evaluate(({ ipcMain }) => {
      globalThis.pgnQaCaptureCalls = 0;
      for (const channel of ['capture','watch']) {
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, () => {
          globalThis.pgnQaCaptureCalls++; return {ok:false, error:'No capture in PGN study test.'};
        });
      }
    });
    await el('pgnOpen').waitFor({state:'visible'});
    await el('positionDetails').evaluate(d => {d.open = true;});
    await el('thinkTime').selectOption('500');
    await paste(sample);
    await at(initial);
    assert.equal(await el('pgnJump').locator('option').count(),15);
    assert.equal(await el('pgnPrevious').isDisabled(),true);
    for (const id of ['captureButton','selectBoardButton','liveButton','loadFenButton'])
      assert.equal(await el(id).isDisabled(),true,id + ' disabled during review');

    // Real en-passant rights come from the game, not a reconstruction from the board.
    await jump(4); await at(ep);
    await el('pgnNext').click(); await at(afterEp);
    await el('pgnPrevious').click(); await at(ep);
    await el('pgnEnd').click();
    await at('rnbq1rk1/1p2ppbp/p2p1np1/8/8/3P1N2/PPP1BPPP/RNBQ1RK1 w - - 1 8');
    assert.equal(await el('pgnNext').isDisabled(),true);
    await el('pgnStart').click(); await at(initial);

    // Analyze a real game root, branch in the PV, return to that same game ply.
    await jump(4); await analyze(ep);
    await page.locator('.candidate-row').nth(1).click();
    const variation = await page.evaluate(() => state.move.candidates[state.selected].steps);
    assert.ok(variation.length >= 2);
    const local = new Chess(ep);
    for (let n=0;n<2;n++) {
      local.move(variation[n].san); await el('pvNext').click();
      assert.equal(await el('fenInput').inputValue(),ep,'branch preview did not mutate the source FEN');
      assert.deepEqual(await board(),expectedPieces(local.fen()));
    }
    await el('pvRoot').click(); await at(ep);

    // Rapid timeline changes must invalidate old results (including any in-flight analysis).
    await jump(0); await at(initial);
    await el('analyzeButton').click();
    await el('pgnEnd').click(); await jump(1); await jump(4);
    await at(ep);
    await page.waitForFunction(() => !state.busy && !state.move && !document.querySelector('.candidate-row'));
    await analyze(ep); await at(ep);

    // Invalid replacement is non-destructive; valid file import works via File API.
    await dialog();
    await el('pgnInput').fill('1. e4 e5 2. Kxe8 *');
    await el('pgnImport').click();
    await page.waitForFunction(() => !!document.querySelector('#pgnError').textContent.trim());
    assert.equal(await el('pgnDialog').evaluate(d=>d.open),true);
    assert.equal(await el('fenInput').inputValue(),ep);
    // Ensure an oversized paste cannot be silently truncated to a valid prefix.
    await el('pgnInput').fill(''); await el('pgnInput').focus();
    const oversized = '1. e4'.padEnd(262144,' ')+' e5 *';
    await page.keyboard.insertText(oversized);
    assert.ok((await el('pgnInput').inputValue()).length > 262144);
    await el('pgnImport').click();
    await page.waitForFunction(() => document.querySelector('#pgnError').textContent.includes('256'));
    assert.equal(await el('fenInput').inputValue(),ep);
    for (const badFile of [Buffer.from([0xf0,0x28,0x8c,0x28]),Buffer.alloc(262145,'x')]) {
      await el('pgnFile').setInputFiles({name:'invalid.pgn',mimeType:'application/x-chess-pgn',buffer:badFile});
      await page.waitForFunction(() => document.querySelector('#pgnError').textContent.includes('UTF-8')
        && document.querySelector('#pgnInput').value === '' && !document.querySelector('#pgnImport').disabled);
      assert.equal(await el('fenInput').inputValue(),ep);
    }
    const filePgn = setup(blackStart,'35... b1=N *');
    await el('pgnFile').setInputFiles({name:'synthetic.pgn',mimeType:'application/x-chess-pgn',buffer:Buffer.from(filePgn)});
    await page.waitForFunction(() => !document.querySelector('#pgnDialog').open ||
      document.querySelector('#pgnInput').value.includes('b1=N'));
    if (await el('pgnDialog').evaluate(d=>d.open)) await el('pgnImport').click();
    await el('pgnDialog').waitFor({state:'hidden'});
    await at(blackStart); await el('pgnNext').click();
    await at('7k/8/8/8/8/8/8/1n5K w - - 0 36');

    // Both sides, both castling directions. FEN includes turn, rights, clocks.
    for (const [moves, finalFen] of [
      ['1. O-O O-O-O *','2kr3r/8/8/8/8/8/8/R4RK1 w - - 2 2'],
      ['1. O-O-O O-O *','r4rk1/8/8/8/8/8/8/2KR3R w - - 2 2'],
    ]) {
      await paste(setup(castleStart,moves)); await at(castleStart);
      await el('pgnEnd').click(); await at(finalFen);
    }
    // Exit preserves the selected position, enables ordinary study, and does not capture.
    const final = await el('fenInput').inputValue();
    await el('pgnClose').click(); await el('pgnStudy').waitFor({state:'hidden'}); await at(final);
    assert.equal(await el('loadFenButton').isEnabled(),true);
    await el('fenInput').fill(initial); await el('loadFenButton').click();
    await page.waitForFunction(f => state.move?.fen === f && !state.busy,initial);
    assert.equal(await app.evaluate(() => globalThis.pgnQaCaptureCalls),0);
    assert.deepEqual(errors,[]);
    console.log('PASS real Electron/Stockfish PGN import, annotations, game navigation, en passant, four castles, black-start promotion, file/paste, PV and stale-result isolation, non-destructive error, safe exit and no capture.');
  } finally {
    await app.close();
    // Only the unique profile created by this run is removed.
    if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('chesslens-pgn-smoke-'))
      await fs.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:100});
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
