'use strict';

const { Chess, DEFAULT_POSITION } = require('chess.js');
const { validatePosition } = require('./position');

const MAX_PGN_BYTES = 256 * 1024;
const MAX_PGN_PLIES = 1024;
const RESULTS = new Set(['1-0', '0-1', '1/2-1/2', '*']);
const TAG_LIMIT = 128;
const RAV_LIMIT = 64;

// Locations are safe to show in the UI: never echo a PGN tag, comment or token.
function failure(source, offset, message) {
  const prior = source.slice(0, offset);
  const line = 1 + (prior.match(/\n/g) || []).length;
  return new Error('PGN line ' + line + ', column ' + (offset - prior.lastIndexOf('\n')) + ': ' + message);
}

// Use chess.js for all chess rules. Scan the PGN container separately so a
// pasted database is never silently truncated to its first game, arbitrary
// comments/tags are not propagated, and skipped variation depth is bounded.
function parsePgn(input) {
  if (typeof input !== 'string') throw new Error('PGN input must be text.');
  if (input.length > MAX_PGN_BYTES || Buffer.byteLength(input, 'utf8') > MAX_PGN_BYTES) {
    throw new Error('PGN is too large. Import one game of at most 256 KiB.');
  }
  const source = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const tag = /\[[ \t]*([A-Za-z0-9_]+)[ \t]+"((?:\\["\\]|[^"\\\n])*)"[ \t]*\]/y;
  const textToken = /[^\s{}();$\[\]]+/y;
  const tags = new Map(), seenTags = new Set(), moves = [];
  let i = 0, depth = 0, variationStart = 0, inMoves = false;
  let board, startFen, marker, pendingNumber;

  function start(offset) {
    if (board) return;
    if (tags.has('variant') && !['standard', 'chess', 'standard chess', 'from position'].includes(tags.get('variant').trim().toLowerCase())) {
      throw failure(source, offset, 'Only standard chess is supported.');
    }
    const setup = tags.get('setup'), fen = tags.get('fen');
    if ((setup !== undefined && setup !== '0' && setup !== '1') || (setup === '1' && !fen) || (setup === '0' && fen !== undefined)) {
      throw failure(source, offset, 'Use SetUp "1" with a valid FEN for a custom starting position.');
    }
    if (tags.has('result') && !RESULTS.has(tags.get('result'))) {
      throw failure(source, offset, 'Invalid Result header. Use 1-0, 0-1, 1/2-1/2, or *.');
    }
    try {
      if (fen !== undefined) {
        const fields = fen.trim().split(/\s+/);
        // chess.js may pad short FENs or parse integer prefixes. Require a
        // complete PGN starting position, including exact counters.
        if (fields.length !== 6 || !/^\d+$/.test(fields[4]) || !/^[1-9]\d*$/.test(fields[5]) ||
            [fields[4], fields[5]].some(n => Number(n) > Number.MAX_SAFE_INTEGER - MAX_PGN_PLIES)) throw new Error();
        // Use the application's shared board/rights/material validation so
        // every imported position is also safe to load in the study view.
        if (fields[2] !== '-' && new Set(fields[2]).size !== fields[2].length) throw new Error();
        if (fields[3] !== '-' && Number(fields[4]) !== 0) throw new Error();
        board = validatePosition(fields.join(' '));
      } else {
        board = new Chess(DEFAULT_POSITION);
      }
    } catch {
      throw failure(source, offset, 'Invalid starting FEN. Check the six FEN fields.');
    }
    startFen = board.fen();
  }

  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === ';' || (ch === '%' && (i === 0 || source[i - 1] === '\n'))) {
      const end = source.indexOf('\n', i + 1);
      i = end === -1 ? source.length : end + 1;
      continue;
    }
    if (ch === '{') {
      const end = source.indexOf('}', i + 1);
      if (end === -1) throw failure(source, i, 'Unclosed brace comment.');
      i = end + 1;
      continue;
    }
    if (ch === '(') {
      if (!moves.length || marker) throw failure(source, i, 'A variation must follow a move before the result.');
      if (depth === 0) variationStart = i;
      if (++depth > RAV_LIMIT) throw failure(source, i, 'Variation nesting is too deep.');
      i++; continue;
    }
    if (ch === ')') {
      if (!depth) throw failure(source, i, 'Unexpected closing variation.');
      depth--; i++; continue;
    }
    if (depth) { i++; continue; } // Mainline only; never apply alternative moves.
    if (ch === '[') {
      if (inMoves) throw failure(source, i, 'Import one game at a time; a new header appeared after the moves.');
      tag.lastIndex = i;
      const hit = tag.exec(source);
      if (!hit) throw failure(source, i, 'Malformed PGN header. Use [Tag "value"].');
      const name = hit[1].toLowerCase();
      if (seenTags.has(name)) throw failure(source, i, 'Duplicate PGN header. Import only one game.');
      if (seenTags.size >= TAG_LIMIT) throw failure(source, i, 'Too many PGN headers.');
      seenTags.add(name);
      if (['variant','setup','fen','result'].includes(name)) tags.set(name, hit[2].replace(/\\(["\\])/g, '$1'));
      i = tag.lastIndex; continue;
    }
    if (marker) throw failure(source, i, 'Extra movetext after the result. Import only one game.');
    inMoves = true; start(i);
    if (ch === '$') {
      const begin = i++;
      while (i < source.length && /[0-9]/.test(source[i])) i++;
      if (i === begin + 1) throw failure(source, begin, 'Expected a numeric annotation after $.');
      continue;
    }
    const begin = i;
    textToken.lastIndex = i;
    const token = textToken.exec(source);
    if (!token) throw failure(source, i, 'Unexpected PGN punctuation.');
    i = textToken.lastIndex;
    let san = token[0];
    const prefix = /^(\d+)(\.{1,3})/.exec(san);
    if (prefix) {
      if (pendingNumber || prefix[2].length === 2 || Number(prefix[1]) !== board.moveNumber()) {
        throw failure(source, begin, 'Move number does not match the current position.');
      }
      pendingNumber = { offset: begin, dots: prefix[2].length };
      san = san.slice(prefix[0].length);
    }
    if (!san || /^[!?]{1,2}$/.test(san)) continue;
    if (san === '...') {
      if (board.turn() !== 'b') throw failure(source, begin, 'The ellipsis denotes Black, but it is White to move.');
      pendingNumber = { offset: pendingNumber ? pendingNumber.offset : begin, dots: 3 };
      continue;
    }
    if (pendingNumber) {
      if (RESULTS.has(san)) throw failure(source, pendingNumber.offset, 'Move number is not followed by a move.');
      if ((pendingNumber.dots === 1) !== (board.turn() === 'w')) {
        throw failure(source, pendingNumber.offset, 'Move number identifies the wrong side to move.');
      }
      pendingNumber = undefined;
    }
    if (RESULTS.has(san)) {
      if (tags.has('result') && tags.get('result') !== san) throw failure(source, begin, 'The Result header and the final result disagree.');
      marker = san; continue;
    }
    if (moves.length >= MAX_PGN_PLIES) throw failure(source, begin, 'One imported game may contain at most 1,024 half-moves.');
    const moveNumber = board.moveNumber(), color = board.turn();
    // Allow conventional annotations and the common zero spelling of castling,
    // but no engine null moves, long coordinate notation, or variant drops.
    san = san.replace(/[!?]{1,2}$/, '').replace(/^0-0(-0)?(?=[+#]?$)/, m => m.replace(/0/g, 'O'));
    let move;
    try {
      if (san.length > 10 || !/^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/.test(san)) throw new Error();
      move = board.move(san, { strict: true });
    } catch {
      throw failure(source, begin, 'Invalid or illegal SAN at ' + moveNumber + (color === 'w' ? '.' : '...') +
        ' (' + (color === 'w' ? 'White' : 'Black') + ' to move).');
    }
    moves.push({ san: move.san, from: move.from, to: move.to, color, fen: move.after, moveNumber });
  }
  if (depth) throw failure(source, variationStart, 'Unclosed variation.');
  if (pendingNumber) throw failure(source, pendingNumber.offset, 'Move number is not followed by a move.');
  if (!moves.length) throw new Error('No mainline moves found. Paste a single game in PGN notation.');
  return { startFen, moves, result: marker || tags.get('result') || '*' };
}

module.exports = { parsePgn, MAX_PGN_BYTES, MAX_PGN_PLIES };
