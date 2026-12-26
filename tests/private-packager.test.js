'use strict';
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), crypto=require('node:crypto'), assert=require('node:assert/strict'),test=require('node:test');
const {check,verify,build}=require('../scripts/package-study-private.cjs');
function temp(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'chesslens-package-check-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('file set is exact; rejects an unexpected local Neo reference',t=>{
  const dir=temp(t);fs.writeFileSync(path.join(dir,'ChessLens.exe'),'fixture');const expected=new Set(['ChessLens.exe']);
  assert.deepEqual(check(dir,expected),['ChessLens.exe']);
  const extra=path.join(dir,'resources','app','assets','pieces');fs.mkdirSync(extra,{recursive:true});fs.writeFileSync(path.join(extra,'wp.png'),'fixture');
  assert.throws(()=>check(dir,expected),/Unexpected bundle file/);
});
test('missing expected file is not accepted',t=>{const dir=temp(t);assert.throws(()=>check(dir,new Set(['stockfish.exe'])),/Missing bundle file/);});
test('checksum mismatch aborts on corrupt archive bytes',async t=>{
  const dir=temp(t),archive=path.join(dir,'fixture.zip'),hash=crypto.createHash('sha256').update('good').digest('hex');
  fs.writeFileSync(archive,'good');await verify(archive,['sha256',hash,'hex']);fs.writeFileSync(archive,'bad');
  await assert.rejects(verify(archive,['sha256',hash,'hex']),/Checksum mismatch/);
});
test('never merges into existing output', {skip:process.platform!=='win32'||process.arch!=='x64'},async t=>{
  const dir=temp(t),existing=path.join(dir,'old-data');fs.writeFileSync(existing,'leave me alone');
  await assert.rejects(build(dir,dir,'','',''),/already exists/);assert.equal(fs.readFileSync(existing,'utf8'),'leave me alone');
});

test('requires private output outside the source tree',{skip:process.platform!=='win32'||process.arch!=='x64'},async t=>{const dir=temp(t);await assert.rejects(build(dir,path.join(dir,'dist'),'','',''),/outside the checkout/);});
