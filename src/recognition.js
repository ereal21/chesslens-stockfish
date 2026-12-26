(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BoardVision = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const SIZE = 48;
  const KEYS = ['wp', 'wn', 'wb', 'wr', 'wq', 'wk', 'bp', 'bn', 'bb', 'br', 'bq', 'bk'];

  function edgeProfile(image, rect, axis) {
    const origin = axis === 'x' ? rect.x : rect.y;
    const length = axis === 'x' ? rect.width : rect.height;
    const otherOrigin = axis === 'x' ? rect.y : rect.x;
    const otherLength = axis === 'x' ? rect.height : rect.width;
    const limit = axis === 'x' ? image.width : image.height;
    const otherLimit = axis === 'x' ? image.height : image.width;
    const start = Math.max(1, Math.floor(origin - length * 0.09));
    const end = Math.min(limit - 1, Math.ceil(origin + length * 1.09));
    const candidates = [], offsets = new Int32Array(112), differences = new Uint16Array(112);
    const step = axis === 'x' ? 4 : image.width * 4;
    for (let j = 0; j < offsets.length; j++) {
      const other = Math.max(0, Math.min(otherLimit - 1, Math.floor(otherOrigin + otherLength * (0.035 + 0.93 * (j + 0.37) / offsets.length))));
      offsets[j] = other * (axis === 'x' ? image.width * 4 : 4);
    }
    const data = image.data;
    for (let position = start; position <= end; position++) {
      let strong = 0;
      const base = (position - 1) * step;
      for (let j = 0; j < offsets.length; j++) {
        const a = base + offsets[j], b = a + step;
        const d = Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]);
        differences[j] = d;
        if (d >= 36) strong++;
      }
      // A grid line crosses the board; individual piece edges normally don't.
      // The 62nd ordered sample cannot reach 36 unless at least 51 do.
      if (strong >= 51) {
        differences.sort();
        candidates.push({ position, value: differences[61] / 3 });
      }
    }
    candidates.sort((a, b) => b.value - a.value);
    const peaks = [];
    for (const candidate of candidates) {
      if (peaks.every(p => Math.abs(p.position - candidate.position) > length / 40)) peaks.push(candidate);
      if (peaks.length === 24) break;
    }
    peaks.sort((a, b) => a.position - b.position);
    return peaks;
  }

  function fitAxis(peaks, origin, length, limit) {
    let best = null;
    const approximateCell = length / 8;
    for (let a = 0; a < peaks.length; a++) for (let b = a + 1; b < peaks.length; b++) {
      for (let distance = 1; distance <= 8; distance++) {
        const step = (peaks[b].position - peaks[a].position) / distance;
        if (step < approximateCell * 0.85 || step > approximateCell * 1.15) continue;
        for (let index = 0; index <= 8 - distance; index++) {
          const start = peaks[a].position - index * step;
          if (Math.abs(start - origin) > approximateCell * 0.7 || start < -2 || start + step * 8 > limit + 2) continue;
          const matched = [];
          for (let line = 0; line <= 8; line++) {
            const expected = start + line * step;
            const peak = peaks.find(p => Math.abs(p.position - expected) <= 2);
            if (peak) matched.push({ line, position: peak.position, value: peak.value });
          }
          const internal = matched.filter(p => p.line > 0 && p.line < 8).length;
          if (internal < 5) continue;
          const quality = internal * 100 + matched.length * 5 + matched.reduce((s, p) => s + Math.min(90, p.value), 0) / matched.length
            - Math.abs(start - origin) / approximateCell - Math.abs(step - approximateCell) / approximateCell;
          if (!best || quality > best.quality) best = { matched, quality };
        }
      }
    }
    if (!best) return null;
    const n = best.matched.length;
    const sx = best.matched.reduce((s, p) => s + p.line, 0), sy = best.matched.reduce((s, p) => s + p.position, 0);
    const sxx = best.matched.reduce((s, p) => s + p.line * p.line, 0), sxy = best.matched.reduce((s, p) => s + p.line * p.position, 0);
    const step = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const start = (sy - step * sx) / n;
    return { start: Math.max(0, start), size: Math.min(limit, start + step * 8) - Math.max(0, start) };
  }

  function refineBoardRect(image, rect) {
    const x = fitAxis(edgeProfile(image, rect, 'x'), rect.x, rect.width, image.width);
    const y = fitAxis(edgeProfile(image, rect, 'y'), rect.y, rect.height, image.height);
    if (!x || !y || Math.abs(x.size - y.size) > Math.max(3, Math.min(x.size, y.size) * 0.015)) return { ...rect, aligned: false };
    return { x: x.start, y: y.start, width: x.size, height: y.size, aligned: true };
  }

  function resizeRegion(image, rect, size = SIZE) {
    const data = new Uint8ClampedArray(size * size * 4), src = image.data;
    const left = new Int32Array(size), right = new Int32Array(size), fx = new Float64Array(size);
    for (let x = 0; x < size; x++) {
      const sx = Math.max(0, Math.min(image.width - 1, rect.x + (x + 0.5) * rect.width / size - 0.5));
      const x0 = Math.floor(sx);
      left[x] = x0 * 4; right[x] = Math.min(image.width - 1, x0 + 1) * 4; fx[x] = sx - x0;
    }
    for (let y = 0; y < size; y++) {
      const sy = Math.max(0, Math.min(image.height - 1, rect.y + (y + 0.5) * rect.height / size - 0.5));
      const y0 = Math.floor(sy), fy = sy - y0;
      const top = y0 * image.width * 4, bottom = Math.min(image.height - 1, y0 + 1) * image.width * 4;
      for (let x = 0; x < size; x++) {
        const a = top + left[x], b = top + right[x], c = bottom + left[x], d = bottom + right[x];
        const f = fx[x], i = (y * size + x) * 4;
        for (let k = 0; k < 4; k++) data[i+k] = (src[a+k] * (1-f) + src[b+k] * f) * (1-fy) + (src[c+k] * (1-f) + src[d+k] * f) * fy;
      }
    }
    return { width: size, height: size, data };
  }

  function prepareTemplates(images) {
    return Object.fromEntries(KEYS.map(key => {
      if (!images[key]) throw new Error(`Piece reference missing: ${key}. Run setup again.`);
      const source = images[key];
      const variants = [0.86, 0.93, 1, 1.07, 1.14].map(scale => {
        const width = source.width / scale, height = source.height / scale;
        return soften(resizeRegion(source, { x: (source.width - width) / 2, y: (source.height - height) / 2, width, height }));
      });
      return [key, { ...variants[2], variants }];
    }));
  }

  function soften(image) {
    // Compare gently blurred, premultiplied pixels to tolerate browser scaling.
    const data = new Uint8ClampedArray(image.data.length);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      let alpha = 0;
      const rgb = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = (Math.max(0, Math.min(SIZE - 1, y + dy)) * SIZE + Math.max(0, Math.min(SIZE - 1, x + dx))) * 4;
        const weight = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
        const a = image.data[j + 3] * weight;
        alpha += a;
        for (let c = 0; c < 3; c++) rgb[c] += image.data[j + c] * a;
      }
      const i = (y * SIZE + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = alpha ? rgb[c] / alpha : 0;
      data[i + 3] = alpha / 16;
    }
    return { width: SIZE, height: SIZE, data };
  }

  function background(tile) {
    const hist = new Uint16Array(3 * 256), result = [0, 0, 0];
    let count = 0;
    // The perimeter median discounts coordinate labels and uses the actual
    // colour of this square, including last-move or selection highlights.
    for (let y = 2; y < SIZE - 2; y++) for (let x = 2; x < SIZE - 2; x++) {
      if (x > 5 && x < SIZE - 6 && y > 4 && y < SIZE - 5) continue;
      const i = (y * SIZE + x) * 4;
      for (let c = 0; c < 3; c++) hist[c * 256 + tile.data[i + c]]++;
      count++;
    }
    for (let c = 0; c < 3; c++) {
      let n = 0;
      for (let v = 0; v < 256; v++) if ((n += hist[c * 256 + v]) > count / 2) { result[c] = v; break; }
    }
    return result;
  }

  function score(tile, template, bg, dx = 0, dy = 0, stride = 1, cutoff = Infinity) {
    let error = 0;
    const count = Math.ceil((SIZE - 8) / stride) ** 2 * 3, limit = cutoff * count * (255 * 255);
    let gain = 1;
    if (template) {
      let product = 0, power = 0;
      for (let y = 5; y < SIZE - 5; y += 3) for (let x = 5; x < SIZE - 5; x += 3) {
        const i = (y * SIZE + x) * 4, t = ((y - dy) * SIZE + x - dx) * 4;
        if (template.data[t + 3] < 240) continue;
        for (let c = 0; c < 3; c++) {
          product += tile.data[i + c] * template.data[t + c];
          power += template.data[t + c] * template.data[t + c];
        }
      }
      if (power) gain = Math.max(0.72, Math.min(1.2, product / power));
    }
    for (let y = 4; y < SIZE - 4; y += stride) {
      if (error > limit) return Infinity;
      for (let x = 4; x < SIZE - 4; x += stride) {
        const i = (y * SIZE + x) * 4;
        const t = ((y - dy) * SIZE + x - dx) * 4;
        const alpha = template ? template.data[t + 3] / 255 : 0;
        for (let c = 0; c < 3; c++) {
          const expected = alpha === 0 ? bg[c] : Math.min(255, template.data[t + c] * gain) * alpha + bg[c] * (1 - alpha);
          const delta = Math.min(110, Math.abs(tile.data[i + c] - expected));
          error += delta * delta;
        }
      }
    }
    return error / count / (255 * 255);
  }

  function matchPiece(tile, reference, bg) {
    let best = { error: Infinity, dx: 0, dy: 0, template: reference };
    for (const template of reference.variants) for (const dy of [-2, 0, 2]) for (const dx of [-2, 0, 2]) {
      const error = score(tile, template, bg, dx, dy, 2, best.error);
      if (error < best.error) best = { error, dx, dy, template };
    }
    let refined = Infinity;
    for (let dy = best.dy - 1; dy <= best.dy + 1; dy++) for (let dx = best.dx - 1; dx <= best.dx + 1; dx++) {
      refined = Math.min(refined, score(tile, best.template, bg, dx, dy, 1, refined));
    }
    return refined;
  }

  // Some replay boards draw a translucent dark disc on empty legal targets.
  // Never remove a mark over a piece: the rest of the inner square must be
  // plain, and the disc itself must be small, round, centred and flat-filled.
  function isMoveDot(raw, bg) {
    const d = raw.data, mid = SIZE / 2, centre = (mid * SIZE + mid) * 4;
    if (Math.max(...bg.map((v, c) => v - d[centre + c])) < 18) return false;
    for (let c = 0; c < 3; c++) if (d[centre + c] > bg[c] + 3) return false;
    let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1, count = 0;
    for (let y = 4; y < SIZE - 4; y++) for (let x = 4; x < SIZE - 4; x++) {
      const i = (y * SIZE + x) * 4;
      if (Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i+1] - bg[1]), Math.abs(d[i+2] - bg[2])) <= 12) continue;
      if (Math.hypot(x + 0.5 - mid, y + 0.5 - mid) > 10) return false;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      count++;
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, fill = count / (w * h);
    if (w < 7 || w > 19 || h < 7 || h > 19 || Math.abs(w - h) > 1 || fill < 0.69 || fill > 0.94 ||
        Math.abs(x0 + x1 + 1 - SIZE) > 2 || Math.abs(y0 + y1 + 1 - SIZE) > 2) return false;
    const r = Math.min(w, h) / 2;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dist = Math.hypot(x - (x0 + x1) / 2, y - (y0 + y1) / 2), i = (y * SIZE + x) * 4;
      if (dist < r - 1.5) for (let c = 0; c < 3; c++) if (Math.abs(d[i+c] - d[centre+c]) > 12) return false;
      if (dist > r + 1) for (let c = 0; c < 3; c++) if (Math.abs(d[i+c] - bg[c]) > 12) return false;
    }
    return true;
  }

  function isUncertain(best, margin) {
    return best.score > 0.014 || (margin < 0.0015 && margin < best.score * 0.35 + 0.0002);
  }

  function sameTile(raw, previous, exact = false) {
    // Screen video can vary by a few color levels on stationary pieces. Compare
    // to the last classified image so small differences never accumulate.
    let different = 0, total = 0;
    for (let i = 0; i < raw.length; i += 4) {
      const diff = Math.abs(raw[i] - previous[i]) + Math.abs(raw[i + 1] - previous[i + 1]) +
        Math.abs(raw[i + 2] - previous[i + 2]);
      if (exact && diff) return false; // Retry a marginal read as soon as its image improves.
      total += diff;
      if (diff > 54 && ++different > 28) return false;
    }
    return total < SIZE * SIZE * 15;
  }

  function recognize(image, rect, templates, orientation = 'w', cache = null) {
    if (!rect || !['x', 'y', 'width', 'height'].every(key => Number.isFinite(rect[key])) || rect.width < 160 || rect.height < 160 || Math.abs(rect.width / rect.height - 1) > 0.15) {
      throw new Error('Select the complete square chessboard, at least 160 pixels wide.');
    }
    if (rect.x < 0 || rect.y < 0 || rect.x + rect.width > image.width + 1 || rect.y + rect.height > image.height + 1) {
      throw new Error('The saved board area is outside this screen. Select the board again.');
    }
    rect = refineBoardRect(image, rect);
    if (Math.abs(rect.width / rect.height - 1) > 0.06) throw new Error('The board grid could not be aligned. Select the complete square board again.');
    const squares = {}, uncertain = [], details = [];
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      const raw = resizeRegion(image, { x: rect.x + col * rect.width / 8, y: rect.y + row * rect.height / 8,
        width: rect.width / 8, height: rect.height / 8 });
      const index = row * 8 + col, old = cache?.[index];
      let best, margin;
      if (old && old.templates === templates && sameTile(raw.data, old.data, isUncertain(old.best, old.margin))) {
        ({ best, margin } = old);
      } else {
        const tile = soften(raw), bg = background(tile);
        const ranked = [{ key: null, score: isMoveDot(raw, bg) ? 0 : score(tile, null, bg) }];
        if (ranked[0].score > 0.0003) for (const key of KEYS) ranked.push({ key, score: matchPiece(tile, templates[key], bg) });
        ranked.sort((a, b) => a.score - b.score);
        best = ranked[0]; margin = ranked.length > 1 ? ranked[1].score - best.score : 1;
        if (cache) cache[index] = { data: raw.data, best, margin, templates };
      }
      const file = orientation === 'w' ? col : 7 - col;
      const rank = orientation === 'w' ? 8 - row : row + 1;
      const square = String.fromCharCode(97 + file) + rank;
      squares[square] = best.key;
      if (isUncertain(best, margin)) uncertain.push(square);
      details.push({ square, piece: best.key, error: best.score, margin });
    }
    // On a minimized/occluded window a flat frame otherwise looks like 64
    // perfect empty squares. It is not evidence that every piece disappeared.
    if (!rect.aligned && details.every(cell => cell.piece === null)) {
      return { squares, uncertain: details.map(cell => cell.square), details, rect };
    }
    return { squares, uncertain, details, rect };
  }
  return { prepareTemplates, recognize, resizeRegion, refineBoardRect, KEYS };
});
