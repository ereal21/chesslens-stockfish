const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');

async function download(url, file, sha256) {
  const response = await fetch(url, { headers: { 'User-Agent': 'ChessLens/1.0' } });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (file.endsWith('.png') && !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
    throw new Error(`Invalid reference image from ${url}. Check the connection and rerun setup.`);
  }
  if (sha256 && crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) {
    throw new Error(`Checksum mismatch: ${file}`);
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, bytes);
}

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  return (await Promise.all(entries.map(e => e.isDirectory() ? walk(path.join(dir, e.name)) : path.join(dir, e.name)))).flat();
}

async function setup() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('This build requires 64-bit Windows.');
  const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  try { await fs.access(electronExe); } catch {
    console.log('Installing the Electron desktop runtime...');
    execFileSync(process.execPath, [path.join(root, 'node_modules', 'electron', 'install.js')], { stdio: 'inherit', windowsHide: true });
  }
  if (process.argv.includes('--study-only')) {
    console.log('Study-only install: skipping optional recognition images.');
  } else {
    console.log('Fetching local recognition references for Neo screen capture...');
    await Promise.all(['w', 'b'].flatMap(c => [...'pnbrqk'].map(async p => {
      const file = path.join(root, 'assets', 'pieces', `${c}${p}.png`);
      try { await fs.access(file); } catch {
        const resource = `chess-themes/pieces/neo/150/${c}${p}.png`;
        try {
          await download(`https://images.chesscomfiles.com/${resource}`, file);
        } catch (error) {
          console.warn(error.message, 'Trying the main Chess.com host.');
          await download(`https://www.chess.com/${resource}`, file);
        }
      }
    }))).catch(error => {
      console.warn('Screen capture references unavailable:', error.message);
      console.warn('Sample positions and FEN study still work. Rerun npm run setup later for capture.');
    });
  }
  const engineDir = path.join(root, 'engine');
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(engineDir, 'manifest.json'), 'utf8'));
    await fs.access(path.join(engineDir, manifest.executable));
  } catch {
    console.log('Downloading Stockfish 19 (official Windows universal build)...');
    const archive = path.join(engineDir, 'stockfish.zip');
    await download('https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-windows-x86-64-universal.zip', archive,
      '3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7');
    execFileSync('tar.exe', ['-xf', archive, '-C', engineDir], { windowsHide: true });
    await fs.unlink(archive);
    const files = await walk(path.join(engineDir, 'stockfish'));
    const exe = files.find(f => /stockfish.*\.exe$/i.test(path.basename(f)));
    if (!exe) throw new Error('Stockfish executable missing from archive.');
    await fs.writeFile(path.join(engineDir, 'manifest.json'), JSON.stringify({
      version: '19', executable: path.relative(engineDir, exe),
      source: 'https://github.com/official-stockfish/Stockfish/tree/sf_19'
    }, null, 2));
  }
  console.log('Ready. Run npm start, or use Start Chess Capture.cmd.');
}
setup().catch(error => { console.error(error); process.exitCode = 1; });
