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
    const values = new Float32Array(limit);
    for (let position = start; position <= end; position++) {
      const differences = [];
      for (let j = 0; j < 112; j++) {
        const other = Math.max(0, Math.min(otherLimit - 1, Math.floor(otherOrigin + otherLength * (0.035 + 0.93 * (j + 0.37) / 112))));
        const a = axis === 'x' ? (other * image.width + position - 1) * 4 : ((position - 1) * image.width + other) * 4;
        const b = axis === 'x' ? a + 4 : a + image.width * 4;
        let difference = 0;
        for (let c = 0; c < 3; c++) difference += Math.abs(image.data[a + c] - image.data[b + c]);
        differences.push(difference / 3);
      }
      differences.sort((a, b) => a - b);
      // A grid line crosses nearly the entire board; a piece edge does not.
      values[position] = differences[61];
    }
    const candidates = [];
    for (let p = start; p <= end; p++) if (values[p] >= 12) candidates.push({ position: p, value: values[p] });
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

  function sample(image, x, y, channel) {
    x = Math.max(0, Math.min(image.width - 1, x));
    y = Math.max(0, Math.min(image.height - 1, y));
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const x1 = Math.min(x0 + 1, image.width - 1), y1 = Math.min(y0 + 1, image.height - 1);
    const tx = x - x0, ty = y - y0;
    const at = (xx, yy) => image.data[(yy * image.width + xx) * 4 + channel];
    return (at(x0, y0) * (1 - tx) + at(x1, y0) * tx) * (1 - ty)
      + (at(x0, y1) * (1 - tx) + at(x1, y1) * tx) * ty;
  }

  function resizeRegion(image, rect, size = SIZE) {
    const out = { width: size, height: size, data: new Uint8ClampedArray(size * size * 4) };
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      for (let c = 0; c < 4; c++) out.data[(y * size + x) * 4 + c] = sample(image,
        rect.x + (x + 0.5) * rect.width / size - 0.5,
        rect.y + (y + 0.5) * rect.height / size - 0.5, c);
    }
    return out;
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
    const channels = [[], [], []];
    // Use the perimeter and its median so coordinates and last-move colors do not dominate.
    for (let y = 2; y < SIZE - 2; y++) for (let x = 2; x < SIZE - 2; x++) {
      if (x > 5 && x < SIZE - 6 && y > 4 && y < SIZE - 5) continue;
      for (let c = 0; c < 3; c++) channels[c].push(tile.data[(y * SIZE + x) * 4 + c]);
    }
    return channels.map(a => a.sort((a, b) => a - b)[Math.floor(a.length / 2)]);
  }

  function score(tile, template, bg, dx = 0, dy = 0, stride = 1) {
    let error = 0, count = 0;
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
    for (let y = 4; y < SIZE - 4; y += stride) for (let x = 4; x < SIZE - 4; x += stride) {
      const i = (y * SIZE + x) * 4;
      const t = ((y - dy) * SIZE + x - dx) * 4;
      const alpha = template ? template.data[t + 3] / 255 : 0;
      for (let c = 0; c < 3; c++) {
        const expected = template ? Math.min(255, template.data[t + c] * gain) * alpha + bg[c] * (1 - alpha) : bg[c];
        const delta = Math.min(110, Math.abs(tile.data[i + c] - expected));
        error += delta * delta;
        count++;
      }
    }
    return error / count / (255 * 255);
  }

  function matchPiece(tile, reference, bg) {
    let best = { error: Infinity, dx: 0, dy: 0, template: reference };
    for (const template of reference.variants) for (const dy of [-2, 0, 2]) for (const dx of [-2, 0, 2]) {
      const error = score(tile, template, bg, dx, dy, 2);
      if (error < best.error) best = { error, dx, dy, template };
    }
    let refined = Infinity;
    for (let dy = best.dy - 1; dy <= best.dy + 1; dy++) for (let dx = best.dx - 1; dx <= best.dx + 1; dx++) {
      refined = Math.min(refined, score(tile, best.template, bg, dx, dy));
    }
    return refined;
  }

  function sameTile(raw, previous) {
    // Screen video can vary by a few color levels on stationary pieces. Compare
    // to the last classified image so small differences never accumulate.
    let different = 0, total = 0;
    for (let i = 0; i < raw.length; i += 4) {
      const diff = Math.abs(raw[i] - previous[i]) + Math.abs(raw[i + 1] - previous[i + 1]) +
        Math.abs(raw[i + 2] - previous[i + 2]);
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
      if (old && old.templates === templates && sameTile(raw.data, old.data)) {
        ({ best, margin } = old);
      } else {
        const tile = soften(raw), bg = background(tile);
        const ranked = [{ key: null, score: score(tile, null, bg) }];
        if (ranked[0].score > 0.0003) for (const key of KEYS) ranked.push({ key, score: matchPiece(tile, templates[key], bg) });
        ranked.sort((a, b) => a.score - b.score);
        best = ranked[0]; margin = ranked.length > 1 ? ranked[1].score - best.score : 1;
        if (cache) cache[index] = { data: raw.data, best, margin, templates };
      }
      const file = orientation === 'w' ? col : 7 - col;
      const rank = orientation === 'w' ? 8 - row : row + 1;
      const square = String.fromCharCode(97 + file) + rank;
      squares[square] = best.key;
      const unsure = best.score > 0.014 || (margin < 0.0015 && margin < best.score * 0.35 + 0.0002);
      if (unsure) uncertain.push(square);
      details.push({ square, piece: best.key, error: best.score, margin });
    }
    return { squares, uncertain, details, rect };
  }
  return { prepareTemplates, recognize, resizeRegion, refineBoardRect, KEYS };
});
