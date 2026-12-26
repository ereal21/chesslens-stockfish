'use strict';
// Offline source-install checks. Never launches binaries or contacts a server.
const fs = require('node:fs/promises');
const path = require('node:path');
const KEYS = ['w', 'b'].flatMap(c => [...'pnbrqk'].map(p => c + p));
const electronPath = root => path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
const piecePath = (root, key) => path.join(root, 'assets', 'pieces', key + '.png');

async function peState(file) {
  let handle;
  try {
    handle = await fs.open(file, 'r');
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size < 64) return 'invalid';
    const dos = Buffer.alloc(64);
    if ((await handle.read(dos, 0, 64, 0)).bytesRead !== 64 || dos.toString('ascii', 0, 2) !== 'MZ') return 'invalid';
    const offset = dos.readUInt32LE(60);
    if (offset < 64 || offset > stat.size - 24) return 'invalid';
    const header = Buffer.alloc(24);
    if ((await handle.read(header, 0, 24, offset)).bytesRead !== 24 ||
        header.readUInt32LE() !== 0x4550 || header.readUInt16LE(4) !== 0x8664) return 'invalid';
    const sections = header.readUInt16LE(6), optional = header.readUInt16LE(20);
    const table = offset + 24 + optional;
    if (sections < 1 || sections > 96 || optional < 2 || table + sections * 40 > stat.size) return 'invalid';
    const magic = Buffer.alloc(2);
    if ((await handle.read(magic, 0, 2, offset + 24)).bytesRead !== 2 || magic.readUInt16LE() !== 0x20b) return 'invalid';
    const data = Buffer.alloc(sections * 40);
    if ((await handle.read(data, 0, data.length, table)).bytesRead !== data.length) return 'invalid';
    for (let n = 0; n < data.length; n += 40) {
      const length = data.readUInt32LE(n + 16), start = data.readUInt32LE(n + 20);
      if (length && (start < table + data.length || start + length > stat.size)) return 'invalid';
    }
    return 'ok';
  } catch (e) { return e.code === 'ENOENT' ? 'missing' : 'unreadable'; }
  finally { if (handle) await handle.close(); }
}

function validReference(bytes) {
  if (bytes.length < 33 || bytes.length > 1024 * 1024 ||
      !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return false;
  const w = bytes.readUInt32BE(16), h = bytes.readUInt32BE(20);
  if (!w || !h || w > 512 || h > 512) return false;
  try { return require('pngjs').PNG.sync.read(bytes, {checkCRC:true}).data.length === w * h * 4; }
  catch (e) { if (e.code === 'MODULE_NOT_FOUND') throw e; return false; }
}
async function referenceState(file) {
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size > 1024 * 1024) return 'invalid';
    return validReference(await fs.readFile(file)) ? 'ok' : 'invalid';
  } catch (e) { return e.code === 'ENOENT' ? 'missing' : (e.code === 'MODULE_NOT_FOUND' ? 'decoder missing' : 'unreadable'); }
}
async function engineState(root) {
  const dir = path.join(root, 'engine');
  let manifest;
  try { manifest = JSON.parse((await fs.readFile(path.join(dir, 'manifest.json'), 'utf8')).replace(/^\uFEFF/, '')); }
  catch (e) { return e.code === 'ENOENT' ? 'manifest missing' : 'invalid manifest'; }
  if (!manifest || typeof manifest.executable !== 'string' || !manifest.executable.trim()) return 'invalid manifest';
  const file = path.resolve(dir, manifest.executable);
  if (!file.startsWith(dir + path.sep)) return 'invalid manifest';
  const state = await peState(file);
  return state === 'ok' ? state : 'executable ' + state;
}
async function inspect(root, platform=process.platform, arch=process.arch, nodeVersion=process.versions.node) {
  const [electron, engine, pieces, chess] = await Promise.all([
    peState(electronPath(root)), engineState(root),
    Promise.all(KEYS.map(key => referenceState(piecePath(root,key)))),
    fs.stat(path.join(root,'node_modules','chess.js','dist','cjs','chess.js')).then(s => s.isFile() && s.size > 0).catch(() => false)
  ]);
  const supported = platform === 'win32' && arch === 'x64';
  const [major,minor] = nodeVersion.split('.').map(Number);
  const nodeOk = major > 22 || (major === 22 && minor >= 12);
  const study = supported && nodeOk && chess && electron === 'ok' && engine === 'ok';
  return { supported, nodeOk, nodeVersion, chess, electron, engine, pieces: Object.fromEntries(KEYS.map((k,i)=>[k,pieces[i]])),
    study, capture: study && pieces.every(p => p === 'ok') };
}
module.exports = {KEYS, electronPath, piecePath, peState, validReference, referenceState, engineState, inspect};
