const { Chess } = require('chess.js');
const vision = require('../src/recognition');
const { images, renderFixture, squaresOf } = require('../tests/fixture');
const game = new Chess();
['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7', 'Re1', 'b5', 'Bb3', 'd6'].forEach(m => game.move(m));
const cases = [
  { name: 'Exact opening', fen: new Chess().fen() },
  { name: '8px extra border', padding: 8 },
  { name: '18px extra border', padding: 18 },
  { name: 'Crop 12px inside board', padding: -12 },
  { name: 'Board offset 14px / -9px', offsetX: 14, offsetY: -9 },
  { name: '90% pieces, shifted 2%', pieceScale: 0.9, shift: [0.02, -0.02] },
  { name: '110% pieces, shifted 2%', pieceScale: 1.1, shift: [-0.02, 0.02] },
  { name: 'Small, noisy, dimmed board', size: 336, noise: 7, brightness: 0.85 },
  { name: 'Flipped, scaled, loose crop', orientation: 'b', size: 467, pieceScale: 0.9, padding: 12 }
];
const templates = vision.prepareTemplates(images);
const results = [];
for (const scenario of cases) {
  const fen = scenario.fen || game.fen();
  const { image, rect } = renderFixture(fen, { ...scenario, offset: 65, highlighted: ['d7', 'd6'] });
  const padding = scenario.padding || 0;
  const selected = { x: rect.x - padding + (scenario.offsetX || 0), y: rect.y - padding + (scenario.offsetY || 0), width: rect.width + padding * 2, height: rect.height + padding * 2 };
  const start = performance.now();
  const detected = vision.recognize(image, selected, templates, scenario.orientation || 'w');
  const expected = squaresOf(fen);
  const wrong = Object.keys(detected.squares).filter(s => (detected.squares[s] || null) !== (expected[s] || null));
  results.push({ case: scenario.name, correct: 64 - wrong.length, uncertain: detected.uncertain.length, ms: Math.round(performance.now() - start), wrong: wrong.join(', ') });
}
console.table(results);
if (process.argv.includes('--json')) console.log(JSON.stringify(results));
