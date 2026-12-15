const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');
const { Chess } = require('chess.js');
const { KEYS } = require('../src/recognition');
const images = Object.fromEntries(KEYS.map(k => [k, PNG.sync.read(fs.readFileSync(path.join(__dirname, '..', 'assets', 'pieces', `${k}.png`)))]));

function renderFixture(fen, { orientation = 'w', size = 600, colors = [[235, 236, 208], [119, 149, 86]], highlighted = [], offset = 0,
  pieceScale = 1, shift = [0, 0], noise = 0, brightness = 1 } = {}) {
  const board = new Chess(fen), image = new PNG({ width: size + 2 * offset, height: size + 2 * offset });
  image.data.fill(25);
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const col = Math.min(7, Math.floor(x * 8 / size)), row = Math.min(7, Math.floor(y * 8 / size));
    const square = orientation === 'w' ? 'abcdefgh'[col] + (8 - row) : 'hgfedcba'[col] + (row + 1);
    const piece = board.get(square);
    const bg = highlighted.includes(square) ? [186, 202, 68] : colors[(row + col) % 2];
    const target = ((y + offset) * image.width + x + offset) * 4;
    const u = (x * 8 / size - col - 0.5 - shift[0]) / pieceScale + 0.5;
    const v = (y * 8 / size - row - 0.5 - shift[1]) / pieceScale + 0.5;
    const reference = piece && u >= 0 && u < 1 && v >= 0 && v < 1 ? images[piece.color + piece.type] : null;
    const px = reference ? Math.min(reference.width - 1, Math.floor(u * reference.width)) : 0;
    const py = reference ? Math.min(reference.height - 1, Math.floor(v * reference.height)) : 0;
    const source = reference ? (py * reference.width + px) * 4 : 0;
    const alpha = reference ? reference.data[source + 3] / 255 : 0;
    for (let c = 0; c < 3; c++) {
      const value = reference ? reference.data[source + c] * alpha + bg[c] * (1 - alpha) : bg[c];
      const jitter = noise ? (((x * 73 + y * 131 + c * 37) % 17) / 8 - 1) * noise : 0;
      image.data[target + c] = Math.max(0, Math.min(255, Math.round(value * brightness + jitter)));
    }
    image.data[target + 3] = 255;
  }
  return { image, rect: { x: offset, y: offset, width: size, height: size } };
}
function squaresOf(fen) {
  const squares = {};
  for (const row of new Chess(fen).board()) for (const p of row) if (p) squares[p.square] = p.color + p.type;
  return squares;
}
module.exports = { images, renderFixture, squaresOf };
