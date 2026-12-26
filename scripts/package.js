const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
async function pack() {
  const output = path.join(root, 'dist', 'Chess Capture');
  await fs.mkdir(output, { recursive: true });
  await fs.cp(path.join(root, 'node_modules', 'electron', 'dist'), output, { recursive: true, force: true });
  await fs.rename(path.join(output, 'electron.exe'), path.join(output, 'Chess Capture.exe'));
  const app = path.join(output, 'resources', 'app');
  await fs.mkdir(app, { recursive: true });
  for (const item of ['src', 'assets', 'engine', 'package.json', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    await fs.cp(path.join(root, item), path.join(app, item), { recursive: true, force: true });
  }
  await fs.cp(path.join(root, 'node_modules', 'chess.js'), path.join(app, 'node_modules', 'chess.js'), { recursive: true, force: true });
  await fs.copyFile(path.join(root, 'README.md'), path.join(output, 'README.md'));
  console.log('This local build may include separately downloaded third-party art. Do not redistribute it as-is.');
  console.log(`Portable app ready: ${path.join(output, 'Chess Capture.exe')}`);
}
pack().catch(error => { console.error(error); process.exitCode = 1; });
