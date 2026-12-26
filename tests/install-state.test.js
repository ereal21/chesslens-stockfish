'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {PNG} = require('pngjs');
const {KEYS, inspect, piecePath, electronPath, peState, validReference, referenceState, engineState} = require('../scripts/install-state');
const {describe} = require('../scripts/doctor');
const {atomicWrite, download, repairReferences, ensureEngine} = require('../scripts/setup');

const png = PNG.sync.write({width:1,height:1,data:Buffer.from([203,158,91,255])});
// A synthetic header, not an executable program. Nothing is launched.
function pe() {
  const b = Buffer.alloc(576);
  b.write('MZ'); b.writeUInt32LE(64,60); b.writeUInt32LE(0x4550,64);
  b.writeUInt16LE(0x8664,68); b.writeUInt16LE(1,70); b.writeUInt16LE(240,84); b.writeUInt16LE(0x20b,88);
  b.writeUInt32LE(64,328+16); b.writeUInt32LE(512,328+20); return b;
}
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'chesslens-install-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const executable = 'custom-test.exe';
  await Promise.all([
    atomicWrite(electronPath(dir),pe()),
    atomicWrite(path.join(dir,'engine',executable),pe()),
    atomicWrite(path.join(dir,'engine','manifest.json'),JSON.stringify({executable})),
    atomicWrite(path.join(dir,'node_modules','chess.js','dist','cjs','chess.js'),'/* fixture */')
  ]);
  return dir;
}
test('healthy source-install components and optional artwork are distinguished', async t=>{
  const dir=await fixture(t);
  const study=await inspect(dir,'win32','x64');
  assert.equal(study.study,true); assert.equal(study.capture,false); assert.match(describe(study),/0\/12 readable/);
  await Promise.all(KEYS.map(k=>atomicWrite(piecePath(dir,k),png)));
  assert.equal((await inspect(dir,'win32','x64')).capture,true);
  assert.equal((await inspect(dir,'linux','x64')).study,false);
});
test('existing empty files never yield a ready message',async t=>{
  const dir=await fixture(t);
  await Promise.all([electronPath(dir),path.join(dir,'engine','custom-test.exe'),...KEYS.map(k=>piecePath(dir,k))].map(f=>atomicWrite(f,'')));
  const s=await inspect(dir,'win32','x64');assert.equal(s.study,false);assert.equal(s.capture,false);
  assert.equal(s.electron,'invalid');assert.equal(s.engine,'executable invalid');assert.match(describe(s),/npm.cmd ci/);
});
test('detects an executable truncated after a plausible PE header',async t=>{
  const dir=await fixture(t); await atomicWrite(electronPath(dir),pe().subarray(0,540));assert.equal(await peState(electronPath(dir)),'invalid');
});
test('PNG signatures alone, incomplete payloads, and CRC damage do not pass',()=>{
  assert.equal(validReference(png),true); assert.equal(validReference(png.subarray(0,8)),false);
  assert.equal(validReference(png.subarray(0,42)),false);
  const damaged=Buffer.from(png);damaged[29]^=1;assert.equal(validReference(damaged),false);
});
test('selective repair fetches only damaged/missing references and waits for every outcome',async t=>{
  const dir=await fixture(t);await Promise.all(KEYS.map(k=>atomicWrite(piecePath(dir,k),png)));
  await atomicWrite(piecePath(dir,'wr'),Buffer.from('bad'));await fs.unlink(piecePath(dir,'bk'));
  const calls=[];const results=await repairReferences(dir,async(url,file)=>{
    const key=path.basename(file,'.png'); calls.push([key,new URL(url).hostname]);
    if(key==='bk' || url.includes('chesscomfiles')) throw new Error('offline fixture');
    await atomicWrite(file,png);
  });
  assert.equal(results.find(r=>r.key==='wr').status,'repaired');assert.equal(results.find(r=>r.key==='bk').status,'unavailable');
  assert.deepEqual(calls.map(x=>x[0]).sort(),['bk','bk','wr','wr']);assert.equal(await referenceState(piecePath(dir,'wr')),'ok');
});
test('bad PNG download leaves previous bytes untouched, verified replacement is committed',async t=>{
  const dir=await fixture(t); const file=piecePath(dir,'wp');await atomicWrite(file,'previous');
  await assert.rejects(download('data:image/png;base64,AAAA',file),/Unreadable reference/);assert.equal(await fs.readFile(file,'utf8'),'previous');
  await download('data:image/png;base64,'+png.toString('base64'),file);assert.deepEqual(await fs.readFile(file),png);
  assert.deepEqual(await fs.readdir(path.dirname(file)),['wp.png']);
});
test('a valid custom Stockfish is retained; an empty executable triggers pinned standard replacement',async t=>{
  const dir=await fixture(t); const downloads=[];
  const fetchFile=async(url,file,digest)=>{assert.match(url,/official-stockfish/);assert.equal(digest.length,64);downloads.push(file);await atomicWrite(file,'fixture');};
  const extract=async(_archive,folder)=>atomicWrite(path.join(folder,'stockfish','stockfish-windows-x86-64-universal.exe'),pe());
  await ensureEngine(dir,fetchFile,extract);assert.equal(downloads.length,0);
  await atomicWrite(path.join(dir,'engine','custom-test.exe'),'');await ensureEngine(dir,fetchFile,extract);
  assert.equal(downloads.length,1);assert.equal(await engineState(dir),'ok');
  assert.equal((await fs.readdir(path.join(dir,'engine'))).some(n=>n.endsWith('.zip')),false);
});
test('failed engine extraction does not replace the manifest',async t=>{
  const dir=await fixture(t);const manifest=path.join(dir,'engine','manifest.json');const before=await fs.readFile(manifest);
  await atomicWrite(path.join(dir,'engine','custom-test.exe'),'');
  await assert.rejects(ensureEngine(dir,async(_url,file)=>atomicWrite(file,'fixture'),async()=>{}),/incomplete/);
  assert.deepEqual(await fs.readFile(manifest),before);
});

test('installer health and runtime accept the same Windows UTF-8 BOM manifest',async t=>{
  const dir=await fixture(t); await atomicWrite(path.join(dir,'engine','manifest.json'),'\uFEFF'+JSON.stringify({executable:'custom-test.exe'}));
  assert.equal(await engineState(dir),'ok');assert.equal(require('../src/engine').enginePath(dir),path.join(dir,'engine','custom-test.exe'));
  assert.equal((await inspect(dir,'win32','x64','22.11.0')).study,false);
});
