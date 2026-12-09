/*
 * Chess Wrapped - a small animated GIF encoder (GIF89a, LZW), no dependencies.
 *
 * Built for board replays: frames share one palette taken from a few sample
 * frames, and each frame after the first only stores the rectangle that changed,
 * with unchanged pixels left transparent. A 100-move game comes out at a few
 * hundred KB.
 *
 *   const bytes = await CW.gif.encode({
 *     width, height, frames: n,
 *     render: i => rgbaPixels,       // Uint8ClampedArray, width * height * 4
 *     delay: i => centiseconds,
 *     samples: [0, n >> 1, n - 1],   // frames to build the palette from
 *     onProgress: (done, total) => {}
 *   });
 */
(function (root) {
  'use strict';
  var CW = root.CW = root.CW || {};
  var TRANSPARENT = 255; // palette index reserved for "same as the frame before"

  function Bytes() { this.buf = new Uint8Array(1 << 16); this.n = 0; }
  Bytes.prototype.need = function (k) {
    if (this.n + k <= this.buf.length) return;
    var size = this.buf.length;
    while (size < this.n + k) size *= 2;
    var next = new Uint8Array(size);
    next.set(this.buf.subarray(0, this.n));
    this.buf = next;
  };
  Bytes.prototype.byte = function (b) { this.need(1); this.buf[this.n++] = b; };
  Bytes.prototype.word = function (w) { this.need(2); this.buf[this.n++] = w & 255; this.buf[this.n++] = (w >> 8) & 255; };
  Bytes.prototype.str = function (s) { for (var i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); };
  Bytes.prototype.done = function () { return this.buf.slice(0, this.n); };

  // Popularity palette over 15-bit colour bins, averaged inside each bin.
  function buildPalette(samples) {
    var sums = new Float64Array(32768 * 4);
    samples.forEach(function (px) {
      for (var i = 0; i < px.length; i += 4) {
        var o = (((px[i] >> 3) << 10) | ((px[i + 1] >> 3) << 5) | (px[i + 2] >> 3)) * 4;
        sums[o] += px[i]; sums[o + 1] += px[i + 1]; sums[o + 2] += px[i + 2]; sums[o + 3]++;
      }
    });
    var bins = [];
    for (var k = 0; k < 32768; k++) if (sums[k * 4 + 3]) bins.push(k);
    bins.sort(function (a, b) { return sums[b * 4 + 3] - sums[a * 4 + 3]; });
    bins = bins.slice(0, 255);
    var pal = new Uint8Array(256 * 3);
    bins.forEach(function (k, i) {
      var c = sums[k * 4 + 3];
      pal[i * 3] = Math.round(sums[k * 4] / c);
      pal[i * 3 + 1] = Math.round(sums[k * 4 + 1] / c);
      pal[i * 3 + 2] = Math.round(sums[k * 4 + 2] / c);
    });
    return { rgb: pal, size: Math.max(1, bins.length) };
  }

  function Mapper(pal) {
    var cache = new Int16Array(32768).fill(-1);
    return function (r, g, b) {
      var k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      var hit = cache[k];
      if (hit >= 0) return hit;
      var best = 0, bd = Infinity;
      for (var i = 0; i < pal.size; i++) {
        var dr = pal.rgb[i * 3] - r, dg = pal.rgb[i * 3 + 1] - g, db = pal.rgb[i * 3 + 2] - b;
        var d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
        if (d < bd) { bd = d; best = i; }
      }
      cache[k] = best;
      return best;
    };
  }

  // LZW-compress palette indices (8-bit) into GIF data sub-blocks.
  function lzw(out, idx) {
    var minCode = 8, clear = 1 << minCode, eoi = clear + 1;
    var next = eoi + 1, size = minCode + 1;
    var table = new Int16Array(4096 * 256), used = [];
    var cur = 0, shift = 0;
    var block = new Uint8Array(255), bn = 0;
    out.byte(minCode);
    function flushBlock() { if (!bn) return; out.byte(bn); out.need(bn); out.buf.set(block.subarray(0, bn), out.n); out.n += bn; bn = 0; }
    function emit(code) {
      cur |= code << shift; shift += size;
      while (shift >= 8) { block[bn++] = cur & 255; cur >>>= 8; shift -= 8; if (bn === 255) flushBlock(); }
    }
    function reset() { for (var i = 0; i < used.length; i++) table[used[i]] = 0; used.length = 0; next = eoi + 1; size = minCode + 1; }
    emit(clear);
    var prefix = idx[0];
    for (var i = 1; i < idx.length; i++) {
      var k = idx[i], key = (prefix << 8) | k, code = table[key];
      if (code) { prefix = code - 1; continue; }
      emit(prefix);
      if (next === 4096) { emit(clear); reset(); }
      else {
        if (next >= (1 << size)) size++;
        table[key] = next + 1; used.push(key); next++;
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (shift > 0) { block[bn++] = cur & 255; if (bn === 255) flushBlock(); }
    flushBlock();
    out.byte(0);
  }

  async function encode(o) {
    var W = o.width, H = o.height, n = o.frames;
    var samples = (o.samples || [0, n - 1]).filter(function (i, k, a) { return i >= 0 && i < n && a.indexOf(i) === k; });
    var pal = buildPalette(samples.map(function (i) { return o.render(i); }));
    var map = Mapper(pal);
    var out = new Bytes();
    out.str('GIF89a');
    out.word(W); out.word(H);
    out.byte(0xF7); out.byte(0); out.byte(0); // global table of 256, colour resolution 8 bits
    out.need(768); out.buf.set(pal.rgb, out.n); out.n += 768;
    out.byte(0x21); out.byte(0xFF); out.byte(11); out.str('NETSCAPE2.0'); out.byte(3); out.byte(1); out.word(0); out.byte(0); // loop forever

    var prev = null, cur = new Uint8Array(W * H), pendingDelay = 0, pending = null;
    function writeFrame(f, delay) {
      out.byte(0x21); out.byte(0xF9); out.byte(4);
      out.byte((1 << 2) | (f.transparent ? 1 : 0)); // keep the frame underneath
      out.word(Math.max(2, Math.round(delay))); out.byte(TRANSPARENT); out.byte(0);
      out.byte(0x2C); out.word(f.x); out.word(f.y); out.word(f.w); out.word(f.h); out.byte(0);
      lzw(out, f.idx);
    }
    for (var i = 0; i < n; i++) {
      var px = o.render(i);
      for (var p = 0, q = 0; p < cur.length; p++, q += 4) cur[p] = map(px[q], px[q + 1], px[q + 2]);
      var delay = o.delay ? o.delay(i) : 50;
      var frame;
      if (!prev) {
        frame = { x: 0, y: 0, w: W, h: H, idx: cur.slice(), transparent: false };
      } else {
        var x0 = W, y0 = H, x1 = -1, y1 = -1;
        for (var y = 0; y < H; y++) {
          var row = y * W;
          for (var x = 0; x < W; x++) {
            if (cur[row + x] !== prev[row + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
          }
        }
        if (x1 < 0) { pendingDelay += delay; continue; } // nothing moved: hold the last frame longer
        var fw = x1 - x0 + 1, fh = y1 - y0 + 1, sub = new Uint8Array(fw * fh);
        for (var yy = 0; yy < fh; yy++) {
          var src = (y0 + yy) * W + x0, dst = yy * fw;
          for (var xx = 0; xx < fw; xx++) {
            var v = cur[src + xx];
            sub[dst + xx] = v === prev[src + xx] ? TRANSPARENT : v;
          }
        }
        frame = { x: x0, y: y0, w: fw, h: fh, idx: sub, transparent: true };
      }
      if (pending) writeFrame(pending, pendingDelay);
      pending = frame; pendingDelay = delay;
      var t = prev; prev = cur; cur = t || new Uint8Array(W * H);
      if (o.onProgress) o.onProgress(i + 1, n);
      if (i % 8 === 7) await new Promise(function (r) { setTimeout(r, 0); });
    }
    if (pending) writeFrame(pending, pendingDelay);
    out.byte(0x3B);
    return out.done();
  }

  CW.gif = { encode: encode };
})(typeof window !== 'undefined' ? window : globalThis);
