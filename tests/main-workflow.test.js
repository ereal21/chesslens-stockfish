// Exercise main-process IPC with synthetic display metadata, image bytes, and engine replies.
// No desktop capture, actual Electron windows, environment changes, or engine startup.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const main = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
const region = { displayId:'2', x:270, y:160, width:320, height:320, frameWidth:1200, frameHeight:800 };
const displays = [
  { id:1, size:{width:2560,height:1440}, scaleFactor:1, bounds:{x:-2560,y:0,width:2560,height:1440} },
  { id:2, size:{width:960,height:640}, scaleFactor:1.25, bounds:{x:0,y:0,width:960,height:640} }
];
function png(w,h) {
  const b = Buffer.alloc(24); b.writeUInt32BE(w,16); b.writeUInt32BE(h,20); return b;
}
function picture(width=1200,height=800,opts={}) {
  return {
    isEmpty:()=>false, getSize:()=>({width,height}), getScaleFactors:()=>opts.scales||[1],
    toPNG:()=>png(opts.pngWidth||width,opts.pngHeight||height),
    crop:rect=>{ opts.onCrop?.(rect); return {toPNG:()=>png(rect.width+(opts.badCrop?1:0),rect.height)}; }
  };
}
async function harness(opts={}) {
  const ipc = {}, events = [], content = {setWindowOpenHandler(){},on(){}};
  const bounds = opts.bounds || {x:200,y:130,width:960,height:600};
  function Window() {
    Object.assign(this,{ webContents:content, once(){},loadFile(){},getBounds:()=>bounds,
      isMinimized:()=>!!opts.minimized,isVisible:()=>!opts.invisible,isFocused:()=>!!opts.focused,isDestroyed:()=>false,
      hide:()=>events.push('hide'),show:()=>events.push('show'),focus:()=>events.push('focus'),showInactive:()=>events.push('inactive') });
  }
  const electron={
    app:{on(){},whenReady:()=>Promise.resolve(),requestSingleInstanceLock:()=>true},
    Menu:{setApplicationMenu(){}},session:{defaultSession:{setPermissionRequestHandler(){},setDisplayMediaRequestHandler(){}}},
    ipcMain:{handle:(k,v)=>ipc[k]=v},BrowserWindow:Window,screen:{getAllDisplays:()=>opts.displays||displays},
    desktopCapturer:{getSources:request=>{ events.push(request); return opts.sources?.(request)||[{display_id:'2',thumbnail:picture()}]; }}
  };
  const requireMock=k=>k==='electron'?electron:k==='./position'?{
    validatePosition:()=>({ moves:()=>['a','b','c','d','e','f'],isInsufficientMaterial:()=>false }),
    describeAnalysis:(fen,raw)=>({...raw,fen})
  }:k==='./engine'?{analyse:opts.analyse,stop:()=>events.push('stop'),shutdown(){},warmup:()=>Promise.resolve()}:require(k);
  vm.runInNewContext(main,{require:requireMock,__dirname:path.join(__dirname,'../src'),process:{env:{}},setTimeout:f=>f()});
  await Promise.resolve();
  return {events,call:(name,...args)=>ipc[name]({sender:content},...args)};
}
test('selected monitor uses its own native dimensions; a clear saved area skips hide/focus',async()=>{
  const h=await harness({bounds:{x:650,y:20,width:300,height:480}});
  const r=await h.call('capture','2',region);
  assert.equal(r.ok,true); assert.deepEqual({...h.events[0].thumbnailSize},{width:1200,height:800});
  assert.equal(h.events.length,1); assert.equal(r.value.width,1200); assert.equal(r.value.height,800);
  assert.equal(r.value.offsetX,228); assert.equal(r.value.offsetY,118);
  const bytes=Buffer.from(r.value.dataUrl.split(',')[1],'base64');
  assert.equal(bytes.readUInt32BE(16),404); assert.equal(bytes.readUInt32BE(20),404);
});
test('mixed-DPI metadata and invalid native crop fall back to correct full-frame PNG coordinates',async()=>{
  for (const [image,w,h] of [[picture(960,640,{scales:[1.25],pngWidth:1200,pngHeight:800}),1200,800],
    [picture(1200,800,{badCrop:true}),1200,800], [picture(1200,800,{onCrop(){throw Error('rejected crop');}}),1200,800]]) {
    const t=await harness({sources:()=>[{display_id:'2',thumbnail:image}]});
    const result=await t.call('capture','2',region); assert.equal(result.ok,true);
    const f=result.value; assert.deepEqual([f.width,f.height,f.offsetX,f.offsetY],[w,h,0,0]);
  }
});
test('full frame on stale geometry; a previously hidden window stays hidden',async()=>{
  const h=await harness({invisible:true});
  const result=await h.call('capture','2',{...region,frameWidth:1600});
  assert.equal(result.ok,true); assert.equal(result.value.offsetX,0); assert.equal(h.events.length,1);
});
test('capture failure restores focus state, releases guard, and never picks another display',async()=>{
  let failed=true;
  const h=await harness({sources:()=>failed?[{display_id:'1',thumbnail:picture()}]:[{display_id:'2',thumbnail:picture()}]});
  const first=await h.call('capture','2'); assert.equal(first.ok,false); assert.match(first.error,/capture this screen/);
  assert.deepEqual(h.events.filter(x=>typeof x==='string'),['hide','inactive']);
  failed=false; assert.equal((await h.call('capture','2')).ok,true);
});
test('missing source ID may fall back only on a single monitor with a single source',async()=>{
  const h=await harness({displays:[displays[1]],focused:true,sources:()=>[{display_id:'',thumbnail:picture()}]});
  assert.equal((await h.call('capture','2')).ok,true);
  assert.deepEqual(h.events.filter(x=>typeof x==='string'),['hide','show','focus']);
  const many=await harness({sources:()=>[{display_id:'',thumbnail:picture()}]});
  assert.equal((await many.call('capture','2')).ok,false);
});
const payload=(fen='start',milliseconds=100)=>({fen,milliseconds,count:6});
const answer=(fen='start',n=6)=>({bestmove:'e2e4',score:{type:'cp',value:25},candidates:Array(n).fill({}),fen});
test('equivalent in-flight requests and later cache hits search only once, without restarting the engine',async()=>{
  let release, calls=0;
  const h=await harness({analyse:()=>{calls++;return new Promise(r=>release=r);}});
  const a=h.call('analyse',payload()), b=h.call('analyse',payload('start','100'));
  await Promise.resolve(); assert.equal(calls,1); release(answer()); const [r1,r2]=await Promise.all([a,b]);
  assert.equal(r1.value.score.value,25); assert.equal(r2.value.score.value,25);
  assert.equal((await h.call('analyse',payload())).ok,true); assert.equal(calls,1); assert.equal(h.events.length,0);
});
test('a later position supersedes an older search; stale failures do not replace the new board',async()=>{
  let reject;
  const h=await harness({analyse:(_,fen)=>fen==='old'?new Promise((r,j)=>reject=j):Promise.resolve(answer(fen))});
  const old=h.call('analyse',payload('old')); await Promise.resolve();
  const next=h.call('analyse',payload('new')); reject(new Error('engine stopped'));
  assert.equal((await old).value.canceled,true); assert.equal((await next).value.fen,'new');
  assert.deepEqual(h.events,['stop']);
});
test('useful partial rankings do not repeat or masquerade as fully cached',async()=>{
  let calls=0;
  const h=await harness({analyse:()=>{calls++;return Promise.resolve(answer('start',3));}});
  assert.equal((await h.call('analyse',payload())).value.candidates.length,3); assert.equal(calls,1);
  assert.equal((await h.call('analyse',payload())).value.candidates.length,3); assert.equal(calls,2);
});
test('empty legal-position replies get one bounded retry and never report a false game ending',async()=>{
  const times=[];
  const h=await harness({analyse:(_,f,time)=>{times.push(time);return {bestmove:'0000',candidates:[]};}});
  const r=await h.call('analyse',payload('start',10000));
  assert.equal(r.ok,false); assert.match(r.error,/returned no move/); assert.deepEqual(times,[10000,500]);
});
