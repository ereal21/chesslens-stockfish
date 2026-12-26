'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const {KEYS, electronPath, piecePath, peState, validReference, referenceState, engineState, inspect} = require('./install-state');
const root = path.resolve(__dirname, '..');

async function atomicWrite(file, bytes) {
  await fs.mkdir(path.dirname(file), {recursive:true});
  const temp = file + '.' + crypto.randomUUID() + '.part';
  try {
    await fs.writeFile(temp, bytes, {flag:'wx'});
    await fs.rename(temp, file);
  } finally { await fs.rm(temp, {force:true}); }
}
async function download(url, file, sha256) {
  const response = await fetch(url, {headers:{'User-Agent':'ChessLens/1.0'}});
  if (!response.ok) throw new Error('Download failed (' + response.status + '): ' + url);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (file.endsWith('.png') && !validReference(bytes)) throw new Error('Unreadable reference image from ' + url);
  if (sha256 && crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('Checksum mismatch: ' + path.basename(file));
  await atomicWrite(file, bytes);
}
async function repairReferences(dir, fetchFile = download) {
  return Promise.all(KEYS.map(async key => {
    const file = piecePath(dir,key), initial = await referenceState(file);
    if (initial === 'ok') return {key, status:'ok'};
    if (initial === 'decoder missing') return {key, status:'missing pngjs; run npm.cmd ci'};
    const resource = 'chess-themes/pieces/neo/150/' + key + '.png';
    for (const host of ['https://images.chesscomfiles.com/', 'https://www.chess.com/']) {
      try {
        await fetchFile(host + resource, file);
        if (await referenceState(file) === 'ok') return {key, status:'repaired'};
      } catch { /* Leave existing bytes untouched on an invalid/failed download. */ }
    }
    return {key, status:'unavailable'};
  }));
}
async function ensureEngine(dir, fetchFile=download, extract=(archive, folder) =>
  execFileSync('tar.exe',['-xf', archive,'-C',folder],{windowsHide:true})) {
  if (await engineState(dir) === 'ok') return;
  console.log('Downloading Stockfish 19 (official Windows universal build)...');
  const folder = path.join(dir,'engine'), archive = path.join(folder,'stockfish-' + crypto.randomUUID() + '.zip');
  await fs.mkdir(folder,{recursive:true});
  const executable = 'stockfish/stockfish-windows-x86-64-universal.exe';
  try {
    await fetchFile('https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-windows-x86-64-universal.zip',
      archive,'3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7');
    await extract(archive,folder);
    if (await peState(path.join(folder,executable)) !== 'ok') throw new Error('Stockfish executable missing or incomplete after extraction.');
    await atomicWrite(path.join(folder,'manifest.json'), JSON.stringify({version:'19',executable,source:'https://github.com/official-stockfish/Stockfish/tree/sf_19'},null,2));
  } finally { await fs.rm(archive,{force:true}); }
}
async function setup() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('This build requires 64-bit Windows.');
  const electronExe = electronPath(root);
  if (await peState(electronExe) === 'missing') {
    console.log('Installing the Electron desktop runtime...');
    execFileSync(process.execPath,[path.join(root,'node_modules','electron','install.js')],{stdio:'inherit',windowsHide:true});
  }
  if (await peState(electronExe) !== 'ok') throw new Error('The Electron runtime is incomplete. Run npm.cmd ci, then rerun setup.');
  if (process.argv.includes('--study-only')) console.log('Study-only install: skipping optional recognition images.');
  else {
    console.log('Checking local recognition references for Neo screen capture...');
    const repaired = await repairReferences(root);
    const bad = repaired.filter(r=>!['ok','repaired'].includes(r.status));
    if (bad.length) console.warn('Capture references unavailable: ' + bad.map(r=>r.key+' ('+r.status+')').join(', ') + '. FEN study does not need these images.');
  }
  await ensureEngine(root);
  const result = await inspect(root);
  if (!result.study) throw new Error('Study setup is incomplete. Run npm.cmd run doctor for component-specific repair steps.');
  console.log(result.capture ? 'Ready for FEN study and screen capture.' : 'Ready for FEN study only. Rerun npm.cmd run setup to enable screen capture.');
  console.log('Run npm start, or use Start Chess Capture.cmd.');
}
if (require.main === module) setup().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports = {atomicWrite, download, repairReferences, ensureEngine};
