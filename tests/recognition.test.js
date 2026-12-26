const test = require('node:test');
const assert = require('node:assert/strict');
const { Chess } = require('chess.js');
const { prepareTemplates, recognize, refineBoardRect } = require('../src/recognition');
const { placementFromSquares } = require('../src/position');
const { images, renderFixture } = require('./fixture');
const templates = prepareTemplates(images);

for (const orientation of ['w', 'b']) for (const size of [320, 600, 763]) {
  test(`recognizes all opening pieces at ${size}px, ${orientation} at bottom`, () => {
    const fen = new Chess().fen();
    const { image, rect } = renderFixture(fen, { orientation, size, offset: 17 });
    const detected = recognize(image, rect, templates, orientation);
    assert.equal(placementFromSquares(detected.squares), fen.split(' ')[0]);
    assert.deepEqual(detected.uncertain, []);
  });
}
test('recognizes a highlighted, brown middlegame with Black at the bottom', () => {
  const game = new Chess();
  for (const move of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6']) game.move(move);
  const { image, rect } = renderFixture(game.fen(), { orientation: 'b', colors: [[240, 217, 181], [181, 136, 99]], highlighted: ['d7', 'd6'] });
  const result = recognize(image, rect, templates, 'b');
  assert.equal(placementFromSquares(result.squares), game.fen().split(' ')[0]);
  assert.deepEqual(result.uncertain, []);
});
test('rejects out-of-screen and non-square selections', () => {
  const { image, rect } = renderFixture(new Chess().fen());
  assert.throws(() => recognize(image, { ...rect, width: 500 }, templates), /square chessboard/);
  assert.throws(() => recognize(image, { ...rect, x: 30 }, templates), /outside this screen/);
});
test('marks a partly obscured piece for review', () => {
  const { image, rect } = renderFixture(new Chess().fen());
  for (let y = 547; y < 575; y++) for (let x = 305; x < 370; x++) {
    const i = (y * image.width + x) * 4;
    image.data[i] = 220; image.data[i + 1] = 35; image.data[i + 2] = 20;
  }
  const detected = recognize(image, rect, templates);
  assert.ok(detected.uncertain.includes('e1'));
});

const game = new Chess();
for (const move of ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6']) game.move(move);
for (const scenario of [
  { name: '8px surrounding border', padding: 8 },
  { name: '18px surrounding border', padding: 18 },
  { name: 'crop 12px inside the board', padding: -12 },
  { name: 'selection shifted right and up', dx: 14, dy: -9 },
  { name: 'smaller pieces with diagonal shift', pieceScale: 0.9, shift: [0.02, -0.02] },
  { name: 'larger pieces with diagonal shift', pieceScale: 1.1, shift: [-0.02, 0.02] },
  { name: 'small dim board with noise', size: 336, noise: 7, brightness: 0.85 },
  { name: 'flipped scaled board with loose crop', orientation: 'b', size: 467, pieceScale: 0.9, padding: 12 }
]) test(`accurately reads ${scenario.name}`, () => {
  const { image, rect } = renderFixture(game.fen(), { ...scenario, offset: 65, highlighted: ['d7', 'd6'] });
  const padding = scenario.padding || 0;
  const selection = { x: rect.x - padding + (scenario.dx || 0), y: rect.y - padding + (scenario.dy || 0), width: rect.width + 2 * padding, height: rect.height + 2 * padding };
  const result = recognize(image, selection, templates, scenario.orientation || 'w');
  assert.equal(placementFromSquares(result.squares), game.fen().split(' ')[0]);
  assert.deepEqual(result.uncertain, []);
  assert.ok(result.rect.aligned);
  for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(result.rect[key] - rect[key]) < 1.5, `${key} should align with the real board`);
});
test('does not invent grid edges on a uniform image', () => {
  const image = { width: 800, height: 800, data: new Uint8ClampedArray(800 * 800 * 4).fill(80) };
  const result = refineBoardRect(image, { x: 50, y: 50, width: 600, height: 600 });
  assert.equal(result.aligned, false);
});
test('corrects a slightly rectangular selection to the square grid', () => {
  const { image, rect } = renderFixture(game.fen(), { offset: 50 });
  const result = recognize(image, { x: 32, y: 45, width: 636, height: 606 }, templates);
  assert.equal(placementFromSquares(result.squares), game.fen().split(' ')[0]);
  assert.deepEqual(result.uncertain, []);
  assert.equal(result.rect.width, rect.width);
  assert.equal(result.rect.height, rect.height);
});

test('reuses identical tiles and reclassifies changed ones without changing recognition results', () => {
  const game = new Chess();
  const cache = [];
  const first = renderFixture(game.fen(), {offset: 30});
  const a = recognize(first.image, first.rect, templates, 'w', cache);
  const snapshot = cache.slice();
  assert.deepEqual(recognize(first.image, first.rect, templates, 'w', cache), a);
  assert.ok(cache.every((entry, i) => entry === snapshot[i]));
  game.move('e4'); game.move('e5');
  const next = renderFixture(game.fen(), {offset: 30});
  const result = recognize(next.image, next.rect, templates, 'w', cache);
  assert.deepEqual(result, recognize(next.image, next.rect, templates));
  assert.equal(placementFromSquares(result.squares), game.fen().split(' ')[0]);
  assert.ok(cache.some((entry, i) => entry !== snapshot[i]));
});

test('a blank or hidden board is never reported as 64 confident empty squares', () => {
  const size = 400;
  const image = { width: size, height: size, data: new Uint8ClampedArray(size * size * 4).fill(100) };
  const lost = recognize(image, { x: 0, y: 0, width: size, height: size }, templates);
  assert.equal(lost.rect.aligned, false);
  assert.equal(new Set(lost.uncertain).size, 64);
});

for (const color of ['w', 'b']) for (const move of ['O-O', 'O-O-O']) {
  test('tracks ' + color + ' ' + move + ' through highlights, cache reuse, and a resized replay board', () => {
    const orientation = color === 'w' ? 'b' : 'w';
    const game = new Chess('r3k2r/8/8/8/8/8/8/R3K2R ' + color + ' KQkq - 0 1');
    const before = renderFixture(game.fen(), { orientation, size: 416, offset: 32 });
    const cache = [];
    const first = recognize(before.image, before.rect, templates, orientation, cache);
    assert.deepEqual(first.uncertain, []);
    const rank = color === 'w' ? '1' : '8', short = move === 'O-O';
    const changed = ['e', short ? 'g' : 'c', short ? 'h' : 'a', short ? 'f' : 'd'].map(f => f + rank);
    game.move(move);
    const after = renderFixture(game.fen(), { orientation, size: 448, offset: 20, highlighted: changed.slice(0, 2) });
    // The user's last selection still points to the old zoom/position.
    const next = recognize(after.image, first.rect, templates, orientation, cache);
    assert.deepEqual(next.uncertain, []);
    assert.equal(placementFromSquares(next.squares), game.fen().split(' ')[0]);
    assert.deepEqual(Object.keys(next.squares).filter(s => next.squares[s] !== first.squares[s]).sort(), changed.sort());
    assert.ok(next.rect.aligned);
  });
}

test('distinct legal-move dots on empty squares do not hide real pieces or require a recapture', () => {
  const fen = new Chess().fen();
  const { image, rect } = renderFixture(fen, { size: 480, highlighted: ['e2'] });
  for (const row of [4, 5]) {
    const col = 4;
    for (let y = row * 60; y < (row + 1) * 60; y++) for (let x = col * 60; x < (col + 1) * 60; x++) {
      if (Math.hypot(x + 0.5 - (col + 0.5) * 60, y + 0.5 - (row + 0.5) * 60) > 10.3) continue;
      const i = 4 * (y * image.width + x);
      for (let c = 0; c < 3; c++) image.data[i + c] = Math.round(image.data[i + c] * 0.28);
    }
  }
  const detected = recognize(image, rect, templates);
  assert.equal(placementFromSquares(detected.squares), fen.split(' ')[0]);
  assert.deepEqual(detected.uncertain, []);
});

test('a square overlay is not suppressed as a move dot; a tiny frame change retries an uncertain read', () => {
  const { image, rect } = renderFixture(new Chess().fen(), { size: 480 });
  for (let y = 258; y < 282; y++) for (let x = 258; x < 282; x++) {
    const i = 4 * (y * image.width + x);
    for (let c = 0; c < 3; c++) image.data[i + c] = Math.round(image.data[i + c] * 0.28);
  }
  const cache = [], idx = 4 * 8 + 4;
  assert.ok(recognize(image, rect, templates, 'w', cache).uncertain.includes('e4'));
  const old = cache[idx], other = cache[idx - 1];
  image.data[4 * (270 * image.width + 270)] += 8;
  recognize(image, rect, templates, 'w', cache);
  assert.notEqual(cache[idx], old);
  assert.equal(cache[idx - 1], other);
});
