'use strict';
// Maintainer prototype: builds a PRIVATE study-only candidate. Does not publish it.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const pinned = {
  electron: ['sha256','489cd061908e697394b004298bf5ffd345c935d10e8ca197ba819f019ab2dec0','hex'],
  stockfish: ['sha256','3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7','hex'],
  chessjs: ['sha512','BBJgrrtKQOzFLonR0l+k64A98NLemPwNsCskwb+29bRwobUa4iTm51E1kwGPbWXAcfdDa18nad6vpPPKPWarqw==','base64']
};
const projectFiles = ['package.json','README.md','LICENSE','THIRD_PARTY_NOTICES.md',
  ...['engine.js','game-review.js','review-explain.js','review-practice.js','review-tools-worker.js','game-report-ui.js','index.html','main.js','position.js','pgn.js','pgn-worker.js','preload.js','recognition.js','renderer.js','styles.css'].map(n=>'src/'+n),
  ...['w','b'].flatMap(c=>Array.from('kqrbnp',p=>'assets/diagram/'+c+p+'.svg'))];
const run=(exe,args)=>execFileSync(exe,args,{windowsHide:true,maxBuffer:16*1024*1024});
const members=(archive)=>run('tar.exe',['-tf',archive]).toString().split(/\r?\n/).filter(n=>n&&!n.endsWith('/'));
async function verify(file,[algo,want,enc]){
  const h=crypto.createHash(algo);for await(const chunk of fs.createReadStream(file))h.update(chunk);
  if(h.digest(enc)!==want)throw Error('Checksum mismatch: '+path.basename(file));
}
function inventory(root){
  const files=[];function visit(dir){ for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
    const abs=path.join(dir,ent.name);if(ent.isDirectory())visit(abs);
    else if(ent.isFile())files.push(path.relative(root,abs).split(path.sep).join('/'));
    else throw Error('Unexpected nonregular package entry: '+ent.name);
  }}visit(root);return files.sort();
}
function check(root,expected){
  const files=inventory(root), actual=new Set(files);
  for(const name of files)if(!expected.has(name))throw Error('Unexpected bundle file: '+name);
  for(const name of expected)if(!actual.has(name))throw Error('Missing bundle file: '+name);
  return files;
}
async function build(root,out,e,s,c){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('64-bit Windows required.');
  if(fs.existsSync(out))throw Error('Output already exists. Choose a new empty destination.');
  const destination=out, rel=path.relative(root,destination);
  if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))throw Error('Choose an output outside the checkout.');
  const git=(...args)=>run('git',['-c','safe.directory='+root.replace(/\\/g,'/'),'-C',root,...args]);
  const rev=git('rev-parse','--verify','HEAD^{commit}').toString().trim();
  const read=(name)=>git('show',rev+':'+name);
  const pkg=JSON.parse(read('package.json'));if(pkg.devDependencies.electron!=='45.2.3'||pkg.dependencies['chess.js']!=='1.4.0')throw Error('Dependency version changed; update pinned input data.');
  await Promise.all([verify(e,pinned.electron),verify(s,pinned.stockfish),verify(c,pinned.chessjs)]);
  const runtime=members(e).map(n=>n==='electron.exe'?'ChessLens.exe':n==='electron_wer.dll'?'ChessLens_wer.dll':n);
  const engine=members(s);if(engine.some(n=>!n.startsWith('stockfish/')))throw Error('Unexpected engine archive structure.');
  out=fs.mkdtempSync(path.join(path.dirname(destination),'.chesslens-study-pending-'));
  // Leave failed partials under this private name; only rename after the complete file check.
  const app=path.join(out,'resources','app'), sf=path.join(app,'engine'), cj=path.join(app,'node_modules','chess.js');
  const appFile=(n,b)=>{const a=path.join(app,n);fs.mkdirSync(path.dirname(a),{recursive:true});fs.writeFileSync(a,b,{flag:'wx'});};
  run('tar.exe',['-xf',e,'-C',out]);fs.renameSync(path.join(out,'electron.exe'),path.join(out,'ChessLens.exe'));
  fs.renameSync(path.join(out,'electron_wer.dll'),path.join(out,'ChessLens_wer.dll'));
  for(const name of projectFiles)appFile(name,read(name));
  fs.mkdirSync(sf);run('tar.exe',['-xf',s,'-C',sf]);
  appFile('engine/manifest.json',JSON.stringify({version:'19',executable:'stockfish/stockfish-windows-x86-64-universal.exe',source:'https://github.com/official-stockfish/Stockfish/tree/sf_19'})+'\n');
  fs.mkdirSync(cj,{recursive:true});const dep=['LICENSE','package.json','dist/cjs/chess.js'];
  run('tar.exe',['-xf',c,'-C',cj,'--strip-components','1',...dep.map(n=>'package/'+n)]);
  const expected=new Set([...runtime,...[...projectFiles,'engine/manifest.json',...engine.map(n=>'engine/'+n),...dep.map(n=>'node_modules/chess.js/'+n)].map(n=>'resources/app/'+n)]);
  const files=check(out,expected);
  const bytes=files.reduce((sum,n)=>sum+fs.statSync(path.join(out,n)).size,0);
  if(fs.existsSync(destination))throw Error('Output appeared during build; leaving private staging untouched.');
  fs.renameSync(out,destination);
  return {source:rev,files,bytes};
}
if(require.main===module){
  const a=process.argv.slice(2);if(a.length!==5){console.error('Usage: node package-study-private.cjs <checkout> <new-output> <electron-win32-x64.zip> <stockfish-universal.zip> <chess.js.tgz>');process.exitCode=2;}
  else build(...a.map(v=>path.resolve(v))).then(r=>console.log(JSON.stringify({privateCandidate:true,source:r.source,files:r.files.length,bytes:r.bytes,verifiedInputs:pinned}))).catch(e=>{console.error(e.message);process.exitCode=1;});
}
module.exports={build,check,inventory,verify};
