// Finished-game review regression. All input is synthetic and local; no desktop frame is read.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Chess } = require('chess.js');
const { _electron: electron } = require('playwright-core');

const root = path.resolve(__dirname, '..');
const whiteMate = 'k7/2Q5/2K5/8/8/8/8/8 w - - 0 1';
const blackMate = '8/8/8/8/8/2k5/2q5/K7 b - - 0 12';
const fixture = (fen, text) => '[SetUp "1"]\n[FEN "' + fen + '"]\n\n' + text;
function longFixture() {
  const b = new Chess();
  let rng = 1764;
  for (let k=0; k<50 && !b.isGameOver(); k++) {
    const choices=b.moves().sort();
    rng=(Math.imul(rng,1664525)+1013904223)>>>0;
    b.move(choices[rng%choices.length]);
  }
  assert.ok(b.history().length>=20);
  // A resignation can end an otherwise nonterminal position.
  b.setHeader('Result', '1-0');
  return b.pgn();
}
async function run() {
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'chesslens-review-regression-'));
  const env={...process.env,CHESS_CAPTURE_TEST_DATA:temp,CHESS_CAPTURE_TEST_HIDDEN:'1'};
  delete env.ELECTRON_RUN_AS_NODE;
  let app;
  try {
    app=await electron.launch({executablePath:env.CHESS_CAPTURE_EXE||require('electron'),
      args:env.CHESS_CAPTURE_EXE?[]:[root],env});
    const p=await app.firstWindow(); p.setDefaultTimeout(25000);
    const errors=[]; p.on('pageerror',err=>errors.push(err.message));
    const el=id=>p.locator('#'+id);
    const rows=p.locator('#gameReviewRows button[data-ply]');
    const open=async()=>{await el('pgnOpen').click();await el('pgnDialog').waitFor({state:'visible'});};
    const paste=async text=>{await open();await el('pgnInput').fill(text);await el('pgnImport').click();
      await el('pgnDialog').waitFor({state:'hidden'});};
    const waitRows=async n=>p.waitForFunction(count=>document.querySelectorAll('#gameReviewRows button[data-ply]').length===count,n);
    const waitFen=async fen=>p.waitForFunction(f=>document.querySelector('#fenInput').value===f,fen);
    const review=async n=>{await el('gameReviewStart').click();await waitRows(n);};
    await app.evaluate(({ipcMain,dialog,clipboard})=>{
      globalThis.qaCaptureCount=0;globalThis.qaSaveCount=0;globalThis.qaCopied=[];
      const copyStub=text=>{globalThis.qaCopied.push(text);}; // never access the real clipboard
      clipboard.writeText=copyStub;if(clipboard.writeText!==copyStub)throw Error('Clipboard test isolation unavailable.');
      dialog.showSaveDialog=async()=>{globalThis.qaSaveCount++;return globalThis.qaSavePath?{canceled:false,filePath:globalThis.qaSavePath}:{canceled:true};};
      for(const channel of ['watch','capture']){
        ipcMain.removeHandler(channel); ipcMain.handle(channel,()=>{++globalThis.qaCaptureCount;return {ok:false,error:'Synthetic offline review only.'};});
      }
    });
    // White moved twice, then Black delivered an actual mate, not just a projected mate.
    const short='[Event "QA_PRIVATE_GAME_TAG"]\n[White "SYNTH_PLAYER_NAME"]\n[Site "C:/Synthetic/secret-file.pgn"]\n\n1. f3 {SYNTH_PRIVATE_COMMENT} e5 2. g4 Qh4# 0-1';
    await paste(short); await review(4);
    assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(x=>Number(x.dataset.ply))),[1,2,3,4]);
    const g=new Chess();g.loadPgn(short);const m=g.history({verbose:true});
    for(const i of [3,0,2]) {
      await rows.nth(i).click();await waitFen(m[i].after);
      assert.equal(await el('pgnJump').evaluate(sel=>sel.selectedIndex),i+1);
    }
    assert.match(await rows.nth(2).innerText(),/g4/);
    await rows.nth(3).click();
    assert.match(await el('gameReviewDetail').innerText(),/mate|#|Qh4/i);
    assert.equal(new Chess(await el('fenInput').inputValue()).isCheckmate(),true);
    assert.ok((await el('gameReviewSummary').innerText()).trim().length>0);
    assert.equal(await el('gameReviewChart').isVisible(),true);
    assert.match(await el('gameReviewPanel').innerText(),/from White.s perspective/i);
    await el('gameReviewFilter').selectOption('turn');
    assert.ok(await rows.nth(2).isVisible(),'forced mate blunder is a turning point');
    const firstTurn=Number(await p.locator('#gameReviewRows button[data-ply]:visible').first().getAttribute('data-ply'));
    await el('gameReviewNext').click();await waitFen(m[firstTurn-1].after);
    await el('gameReviewFilter').selectOption('all');
    await el('gameReviewChart').evaluate(svg=>{const target=new DOMPoint(6+628/3,56).matrixTransform(svg.getScreenCTM());
      svg.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:target.x,clientY:target.y}));});
    await waitFen(m[1].after);await rows.nth(3).click();await waitFen(m[3].after);
    assert.match(await rows.nth(3).innerText(),/checkmate|black (wins|mates)/i);
    assert.ok(!(await p.locator('body').innerText()).includes('QA_PRIVATE_GAME_TAG'));
    assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('QA_PRIVATE_GAME_TAG')),false);
    await el('exportReview').click();await el('exportDialog').waitFor({state:'visible'});
    const md=await el('reviewExportText').inputValue();assert.match(md,/Qh4#/);assert.match(md,/^#/m);
    assert.doesNotMatch(md,/QA_PRIVATE_GAME_TAG|SYNTH_PLAYER_NAME|SYNTH_PRIVATE_COMMENT|C:\/Synthetic|secret-file\.pgn|\[Event|\[White|\[Site/);
    assert.equal(await app.evaluate(()=>globalThis.qaSaveCount),0);await el('saveExport').click();
    await p.waitForFunction(()=>/no file saved/i.test(document.querySelector('#exportStatus').textContent));
    assert.equal(await app.evaluate(()=>globalThis.qaSaveCount),1);
    const saved=path.join(temp,'synthetic-reviewed-game.md');
    await assert.rejects(fs.stat(saved),{code:'ENOENT'});
    assert.deepEqual(await app.evaluate(()=>globalThis.qaCopied),[]);
    await el('copyExport').click();await p.waitForFunction(()=>/copied/i.test(document.querySelector('#exportStatus').textContent));
    assert.deepEqual(await app.evaluate(()=>globalThis.qaCopied),[md]);
    await app.evaluate((_,value)=>{globalThis.qaSavePath=value;},saved);
    await el('saveExport').click();await p.waitForFunction(()=>/report saved/i.test(document.querySelector('#exportStatus').textContent));
    assert.equal(await fs.readFile(saved,'utf8'),md);
    assert.equal(await app.evaluate(()=>globalThis.qaSaveCount),2);await el('closeExport').click();
    console.log('PASS review, trend navigation, terminal labels, private Markdown export');
    // Bad replacement must not erase the existing report or the recorded selection.
    await open();await el('pgnInput').fill('1. e4 Ke1 *');await el('pgnImport').click();
    await p.waitForFunction(()=>!!document.querySelector('#pgnError').textContent.trim());
    await el('pgnCancel').click();assert.equal(await rows.count(),4);await waitFen(m[3].after);
    // Unique mate-in-one and a played immediately drawn alternative must remain distinct.
    await paste(fixture(whiteMate,'1. Qb6 1/2-1/2'));await waitRows(0);
    await review(1);await rows.first().click();
    assert.equal(new Chess(await el('fenInput').inputValue()).isStalemate(),true);
    assert.match(await el('gameReviewDetail').innerText(),/stalemate|draw/i);
    assert.match(await el('gameReviewDetail').innerText(),/Qb7|mate/i);
    await el('practiceStart').click();await el('practiceDialog').waitFor({state:'visible'});
    assert.equal(await el('practiceBoard').locator('[data-practice-square]').count(),64);
    assert.equal(await el('practiceSolution').isVisible(),false);
    assert.doesNotMatch(await el('practiceDialog').innerText(),/Qb7|Qb6|[+-]M1|[+-][0-9]+\.[0-9]{2}/);
    assert.equal(await el('practiceBoard').locator('svg,[class*=arrow],[data-quality]').count(),0);
    assert.equal(await el('practiceDialog').evaluate(d=>getComputedStyle(d,'::backdrop').backgroundColor),'rgb(11, 16, 13)');
    await el('practiceAnswer').fill('Qb6');await el('practiceCheck').click();
    await p.waitForFunction(()=>!!document.querySelector('#practiceStatus').textContent.trim());
    const wrong=await el('practiceStatus').innerText();assert.match(wrong,/legal.+not deliver checkmate/i);
    await el('practiceAnswer').fill('c7b7');await el('practiceCheck').click();
    await p.waitForFunction(old=>{const t=document.querySelector('#practiceStatus').textContent;return t!==old && !!t;},wrong);
    assert.match(await el('practiceStatus').innerText(),/correct|match|found|right|nice|best|mate/i);
    await el('practiceReveal').click();await el('practiceSolution').waitFor({state:'visible'});assert.match(await el('practiceSolution').innerText(),/Qb7#/);
    await el('practiceClose').click();await waitFen(new Chess(whiteMate).move('Qb6').after);
    const queenLoss=new Chess();for(const san of ['e4','e5','Qh5','Nc6'])queenLoss.move(san);
    await paste(fixture(queenLoss.fen(),'3. Qxe5+ *'));await review(1);await el('practiceStart').click();
    await el('practiceDialog').waitFor({state:'visible'});const unchanged=await el('fenInput').inputValue();
    await el('practiceAnswer').fill('Qxe5+');await el('practiceCheck').click();
    await p.waitForFunction(()=>/legal.+not graded/i.test(document.querySelector('#practiceStatus').textContent));
    assert.equal(await el('practiceSolution').isVisible(),false);
    await el('practiceClose').click();await waitFen(unchanged);
    console.log('PASS retry drill rejects the played move, accepts unique mate, reveals the legal line');
    await paste(fixture(blackMate,'12... Qb2# 0-1'));await review(1);await rows.first().click();
    assert.equal(new Chess(await el('fenInput').inputValue()).isCheckmate(),true);
    assert.match(await rows.first().innerText(),/Qb2#/);
    console.log('PASS known missed mate/stalemate and Black mating move');
    // Cancel a partial report; completed rows stay available, then a different import clears them.
    const long=longFixture();
    await paste(long);
    // Hidden Electron windows throttle animation frames. Arm a DOM observer before starting so
    // the real Cancel button is activated on the first streamed row even on fast machines.
    await p.evaluate(()=>{
      const out=document.querySelector('#gameReviewRows'), stop=document.querySelector('#gameReviewCancel');
      const observer=new MutationObserver(()=>{if(!stop.disabled && out.querySelector('button[data-ply]')){observer.disconnect();stop.click();}});
      observer.observe(out,{childList:true});
    });
    await el('gameReviewStart').click();
    await p.waitForFunction(()=>/cancel|stop/i.test(document.querySelector('#gameReviewStatus').textContent));
    const keep=await rows.count();assert.ok(keep>0&&keep<50);
    await rows.first().click();
    await el('exportReview').click();await el('exportDialog').waitFor({state:'visible'});
    const partial=await el('reviewExportText').inputValue();assert.match(partial,/partial report/i);
    assert.ok(partial.includes('Reviewed: '+keep+' of 50 half-moves'));
    assert.equal(partial.split('## Reviewed moves')[1].split('\n').filter(l=>l.startsWith('- ')).length,keep);
    await el('closeExport').click();await paste(short);await waitRows(0);
    console.log('PASS real partial cancellation kept completed rows');
    // Replace a running review. Delayed status/results for the old game must stay out of this report.
    await p.evaluate(()=>{document.querySelector('#gameReviewStart').click();document.querySelector('#pgnOpen').click();});
    await el('pgnInput').fill(fixture(whiteMate,'1. Qb7# 1-0'));await el('pgnImport').click();
    await p.waitForFunction(()=>!document.querySelector('#pgnDialog').open || !!document.querySelector('#pgnError').textContent);
    assert.equal(await el('pgnError').innerText(),'','the replacement PGN was accepted');
    await waitRows(0);await review(1);await rows.first().click();
    assert.match(await rows.first().innerText(),/Qb7#/);
    console.log('PASS replaced in-flight review never polluted the new report');
    await el('pgnClose').click();await el('pgnStudy').waitFor({state:'hidden'});
    await el('positionDetails').evaluate(d=>{d.open=true;});
    await el('fenInput').fill(blackMate);await el('loadFenButton').click();
    await el('fenNotes').waitFor({state:'visible'});
    assert.ok((await el('fenNotes').innerText()).trim().length>0,'pasted FEN has a factual position report');
    assert.equal(await app.evaluate(()=>globalThis.qaCaptureCount),0);
    assert.equal(await app.evaluate(()=>globalThis.qaSaveCount),2,'no automatic export');
    assert.equal(await app.evaluate(()=>globalThis.qaCopied.length),1,'no automatic copying');
    assert.deepEqual(errors,[]);
    console.log('PASS real offline Electron/Stockfish game review: move explanations, chart, correct navigation, opposite-side mate, missed mate/stalemate, cancel/reimport, privacy, FEN notes, zero capture.');
  } finally {
    if(app) await app.close();
    if(path.dirname(temp)===path.resolve(os.tmpdir()) && path.basename(temp).startsWith('chesslens-review-regression-')) {
      await fs.rm(temp,{recursive:true,force:true,maxRetries:4,retryDelay:100});
    }
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
