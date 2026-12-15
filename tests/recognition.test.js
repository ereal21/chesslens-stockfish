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
