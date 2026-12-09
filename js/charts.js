/*
 * Chess Wrapped - charts. Plain SVG, no library.
 *
 * Colour jobs (validated for CVD and contrast against the #121419 chart panel):
 *   time class (identity)  categorical, fixed order: orange, aqua, violet, yellow, magenta, green
 *   result (polarity)      win blue, draw grey, loss red
 *   games played (amount)  one green ramp, few -> many
 * Labels never wear series colours; a mark beside the text carries identity.
 */
(function (root) {
  'use strict';
  const CW = root.CW = root.CW || {};
  const NS = 'http://www.w3.org/2000/svg';

  const COLORS = {
    cls: { bullet: '#e76624', blitz: '#00a888', rapid: '#9887ef', classical: '#d28e05', daily: '#e24d8b', ultrabullet: '#0aac23' },
    win: '#338ced', draw: '#6f6f6f', loss: '#eb6263',
    ramp: ['#0d6b22', '#138a2c', '#2fb34a', '#6fd67f', '#b7f0bf'],
    volume: '#2fb34a',
    empty: '#22262d',
    grid: '#262a32', axis: '#3d434e', ink: '#f3f4f6', ink2: '#a8afbb', surface: '#121419'
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function text(parent, x, y, str, attrs) {
    const t = el('text', Object.assign({ x: x, y: y, fill: COLORS.ink2, 'font-size': 11 }, attrs || {}), parent);
    t.textContent = str;
    return t;
  }
  function h(tag, cls, str) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (str != null) n.textContent = str;
    return n;
  }
  const fmt = n => Math.round(n).toLocaleString();
  const pct = x => (x == null ? 'n/a' : Math.round(x * 100) + '%');
  const fmtDate = t => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const wdlText = o => o.w + 'W ' + o.d + 'D ' + o.l + 'L';

  /* ---------------- tooltip (one for the page) ---------------- */
  let tip = null;
  function tooltip() {
    if (tip) return tip;
    tip = h('div', 'cw-tip');
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
    return tip;
  }
  // rows: [{ value, label, key: colour or null }]
  function showTip(x, y, title, rows) {
    const t = tooltip();
    t.textContent = '';
    if (title) t.appendChild(h('div', 'cw-tip-title', title));
    rows.forEach(r => {
      const row = h('div', 'cw-tip-row');
      if (r.key) { const k = h('span', 'cw-tip-key'); k.style.background = r.key; row.appendChild(k); }
      row.appendChild(h('strong', null, r.value));
      if (r.label) row.appendChild(h('span', null, r.label));
      t.appendChild(row);
    });
    t.style.display = 'block';
    const w = t.offsetWidth, ht = t.offsetHeight;
    let left = x + 14, top = y - ht - 12;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top < 8) top = y + 16;
    t.style.left = Math.max(8, left) + 'px';
    t.style.top = top + 'px';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }
  function tipAtElement(node, title, rows) {
    const r = node.getBoundingClientRect();
    showTip(r.left + r.width / 2, r.top, title, rows);
  }

  function frame(container, height, label) {
    container.textContent = '';
    const width = Math.max(260, Math.floor(container.clientWidth || 320));
    const svg = el('svg', { viewBox: '0 0 ' + width + ' ' + height, width: '100%', height: height, role: 'img', 'aria-label': label });
    container.appendChild(svg);
    return { svg: svg, width: width, height: height };
  }

  function niceStep(range, target) {
    const raw = range / Math.max(1, target);
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  }

  function legend(container, items, kind) {
    const lg = h('div', 'cw-legend');
    items.forEach(it => {
      const i = h('span', 'cw-legend-item');
      const k = h('span', kind === 'line' ? 'cw-key-line' : 'cw-key-box');
      k.style.background = it.color;
      i.appendChild(k);
      i.appendChild(document.createTextNode(it.label));
      lg.appendChild(i);
    });
    container.appendChild(lg);
    return lg;
  }

  /* ---------------- rating over time (lines, crosshair) ---------------- */
  function ratingLines(container, series, opts) {
    opts = opts || {};
    const H = opts.height || 220;
    const { svg, width } = frame(container, H, 'Rating over the year by time control');
    const pad = { l: 40, r: series.length <= 4 ? 64 : 16, t: 16, b: 24 };
    const year = opts.year;
    const x0 = opts.from || new Date(year, 0, 1).getTime();
    const x1 = Math.max(new Date(Math.min(Date.now(), new Date(year + 1, 0, 1).getTime())).getTime(), ...series.map(s => s.points[s.points.length - 1].t));
    let lo = Infinity, hi = -Infinity;
    series.forEach(s => s.points.forEach(p => { if (p.r < lo) lo = p.r; if (p.r > hi) hi = p.r; }));
    const step = niceStep(hi - lo || 50, 4);
    lo = Math.floor((lo - step * 0.25) / step) * step;
    hi = Math.ceil((hi + step * 0.25) / step) * step;
    const X = t => pad.l + (t - x0) / (x1 - x0) * (width - pad.l - pad.r);
    const Y = r => pad.t + (hi - r) / (hi - lo) * (H - pad.t - pad.b);

    for (let v = lo; v <= hi + 0.1; v += step) {
      el('line', { x1: pad.l, x2: width - pad.r, y1: Y(v), y2: Y(v), stroke: v === lo ? COLORS.axis : COLORS.grid, 'stroke-width': 1 }, svg);
      text(svg, pad.l - 6, Y(v) + 4, fmt(v), { 'text-anchor': 'end', 'font-variant-numeric': 'tabular-nums' });
    }
    const lastMonth = new Date(x1).getMonth();
    const firstMonth = opts.from ? new Date(opts.from).getMonth() + (new Date(opts.from).getDate() > 1 ? 1 : 0) : 0;
    for (let m = firstMonth; m <= lastMonth; m += (width < 420 && !opts.from ? 3 : 1)) {
      const t = new Date(year, m, 1).getTime();
      text(svg, X(t), H - 6, MONTHS[m], { 'text-anchor': 'start' });
    }
    series.forEach(s => {
      const d = s.points.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.r).toFixed(1)).join('');
      el('path', { d: d, fill: 'none', stroke: COLORS.cls[s.key] || COLORS.ink2, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    });
    // end dots + direct labels (only if they do not collide)
    const ends = series.map(s => { const p = s.points[s.points.length - 1]; return { s: s, x: X(p.t), y: Y(p.r), r: p.r }; }).sort((a, b) => a.y - b.y);
    const collide = ends.some((e, i) => i && e.y - ends[i - 1].y < 26);
    ends.forEach(e => {
      el('circle', { cx: e.x, cy: e.y, r: 4, fill: COLORS.cls[e.s.key], stroke: COLORS.surface, 'stroke-width': 2 }, svg);
      if (series.length <= 4 && !collide) {
        text(svg, e.x + 8, e.y - 2, e.s.label, { fill: COLORS.ink2 });
        text(svg, e.x + 8, e.y + 11, fmt(e.r), { fill: COLORS.ink, 'font-weight': 700 });
      }
    });
    // the one extreme worth labelling: the main series' peak
    if (opts.peak) {
      const s = series[0], pk = s.points.reduce((a, b) => (b.r > a.r ? b : a));
      el('circle', { cx: X(pk.t), cy: Y(pk.r), r: 4, fill: COLORS.cls[s.key], stroke: COLORS.surface, 'stroke-width': 2 }, svg);
      const left = X(pk.t) > width * 0.7;
      text(svg, X(pk.t) + (left ? -8 : 8), Y(pk.r) - 6, 'Peak ' + fmt(pk.r), { fill: COLORS.ink, 'text-anchor': left ? 'end' : 'start', 'font-weight': 700 });
    }

    // crosshair: snaps to the nearest game date across all series
    const cross = el('line', { y1: pad.t, y2: H - pad.b, stroke: COLORS.ink2, 'stroke-width': 1, visibility: 'hidden' }, svg);
    const dots = series.map(s => el('circle', { r: 4, fill: COLORS.cls[s.key], stroke: COLORS.surface, 'stroke-width': 2, visibility: 'hidden' }, svg));
    const allT = [].concat(...series.map(s => s.points.map(p => p.t))).sort((a, b) => a - b);
    const at = (s, t) => { let lo2 = 0, hi2 = s.points.length - 1, best = null; while (lo2 <= hi2) { const m = (lo2 + hi2) >> 1; if (s.points[m].t <= t) { best = s.points[m]; lo2 = m + 1; } else hi2 = m - 1; } return best; };
    let idx = allT.length - 1;
    const show = (t, cx, cy) => {
      cross.setAttribute('x1', X(t)); cross.setAttribute('x2', X(t)); cross.setAttribute('visibility', 'visible');
      const rows = [];
      series.forEach((s, i) => {
        const p = at(s, t);
        if (!p) { dots[i].setAttribute('visibility', 'hidden'); return; }
        dots[i].setAttribute('cx', X(t)); dots[i].setAttribute('cy', Y(p.r)); dots[i].setAttribute('visibility', 'visible');
        rows.push({ value: fmt(p.r), label: s.label, key: COLORS.cls[s.key] });
      });
      if (cx == null) { const r = svg.getBoundingClientRect(); cx = r.left + X(t) * r.width / width; cy = r.top + pad.t; }
      showTip(cx, cy, fmtDate(t), rows);
    };
    const hide = () => { cross.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); hideTip(); };
    const hit = el('rect', { x: pad.l, y: 0, width: width - pad.l - pad.r + 8, height: H, fill: 'transparent' }, svg);
    hit.addEventListener('pointermove', ev => {
      const r = svg.getBoundingClientRect();
      const t = x0 + ((ev.clientX - r.left) * width / r.width - pad.l) / (width - pad.l - pad.r) * (x1 - x0);
      let lo2 = 0, hi2 = allT.length - 1;
      while (lo2 < hi2) { const m = (lo2 + hi2) >> 1; if (allT[m] < t) lo2 = m + 1; else hi2 = m; }
      idx = lo2 > 0 && Math.abs(allT[lo2 - 1] - t) < Math.abs(allT[lo2] - t) ? lo2 - 1 : lo2;
      show(allT[idx], ev.clientX, ev.clientY);
    });
    hit.addEventListener('pointerleave', hide);
    svg.setAttribute('tabindex', '0');
    svg.addEventListener('keydown', ev => {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      ev.preventDefault(); ev.stopPropagation();
      const day = 86400e3, cur = allT[idx];
      if (ev.key === 'ArrowRight') { while (idx < allT.length - 1 && allT[idx] - cur < day) idx++; }
      else { while (idx > 0 && cur - allT[idx] < day) idx--; }
      show(allT[idx]);
    });
    svg.addEventListener('focus', () => show(allT[idx]));
    svg.addEventListener('blur', hide);
    if (series.length >= 2) legend(container, series.map(s => ({ label: s.label, color: COLORS.cls[s.key] })), 'line');
  }

  /* ---------------- calendar: twelve small months ---------------- */
  function rampColor(n) {
    if (!n) return COLORS.empty;
    return COLORS.ramp[n <= 2 ? 0 : n <= 5 ? 1 : n <= 10 ? 2 : n <= 20 ? 3 : 4];
  }
  function calendarMonths(container, cal, year, opts) {
    opts = opts || {};
    container.textContent = '';
    const width = Math.max(260, container.clientWidth || 320);
    const cols = opts.cols || (width < 520 ? 3 : width < 900 ? 4 : 6);
    const gap = 2, monthGap = 14;
    const cell = Math.min(opts.maxCell || 16, Math.floor(((width - (cols - 1) * monthGap) / cols - 6 * gap) / 7));
    const mW = cell * 7 + gap * 6, mH = 16 + cell * 6 + gap * 5;
    const rows = Math.ceil(12 / cols);
    const W = cols * mW + (cols - 1) * monthGap, H = rows * mH + (rows - 1) * 12;
    const svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'img', 'aria-label': 'Games played each day of ' + year }, container);
    svg.style.maxWidth = W + 'px';
    const cells = [];
    for (let m = 0; m < 12; m++) {
      const ox = (m % cols) * (mW + monthGap), oy = Math.floor(m / cols) * (mH + 12);
      // optional: the month's game count on its label, the busiest month picked out
      const future = opts.through != null && m > opts.through;
      if (opts.totals) {
        const hot = m === opts.highlight;
        const lab = text(svg, ox, oy + 11, MONTHS[m], hot ? { 'font-size': 11, 'font-weight': 700, fill: COLORS.ink } : { 'font-size': 11 });
        if (!future) { const n = el('tspan', hot ? { 'font-weight': 700, fill: COLORS.ink } : { 'font-weight': 700 }, lab); n.textContent = '  ' + fmt(opts.totals[m] || 0); }
        if (m === opts.highlight) el('rect', { x: ox, y: oy + 13.5, width: mW, height: 1.5, rx: 0.75, fill: COLORS.ink }, svg);
      } else text(svg, ox, oy + 11, MONTHS[m], { 'font-size': 11 });
      const first = new Date(year, m, 1).getDay(), days = new Date(year, m + 1, 0).getDate();
      for (let d = 1; d <= days; d++) {
        const slot = first + d - 1;
        const key = year + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
        const v = cal[key];
        const x = ox + (slot % 7) * (cell + gap), y = oy + 16 + Math.floor(slot / 7) * (cell + gap);
        el('rect', { x: x, y: y, width: cell, height: cell, rx: 2, fill: rampColor(v ? v.games : 0) }, svg);
        cells.push({ x: x, y: y, key: key, v: v });
      }
    }
    const ring = el('rect', { width: cell + 2, height: cell + 2, rx: 3, fill: 'none', stroke: COLORS.ink, 'stroke-width': 1.5, visibility: 'hidden' }, svg);
    // the whole grid is the hit area: nearest day wins
    svg.addEventListener('pointermove', ev => {
      const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) * W / r.width, sy = (ev.clientY - r.top) * H / r.height;
      let best = null, bd = Infinity;
      cells.forEach(c => { const dx = c.x + cell / 2 - sx, dy = c.y + cell / 2 - sy, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; best = c; } });
      if (!best || bd > (cell * 1.5) * (cell * 1.5)) { ring.setAttribute('visibility', 'hidden'); hideTip(); return; }
      ring.setAttribute('x', best.x - 1); ring.setAttribute('y', best.y - 1); ring.setAttribute('visibility', 'visible');
      const date = new Date(best.key + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      const v = best.v;
      showTip(ev.clientX, ev.clientY, date, v ? [
        { value: fmt(v.games), label: v.games === 1 ? 'game' : 'games' },
        { value: wdlText(v), label: '' },
        v.hasDelta ? { value: (v.delta > 0 ? '+' : '') + fmt(v.delta), label: 'rating' } : null
      ].filter(Boolean) : [{ value: '0', label: 'games' }]);
    });
    svg.addEventListener('pointerleave', () => { ring.setAttribute('visibility', 'hidden'); hideTip(); });
    const lg = h('div', 'cw-legend cw-ramp-legend');
    lg.appendChild(document.createTextNode('Fewer'));
    [COLORS.empty].concat(COLORS.ramp).forEach(c => { const k = h('span', 'cw-key-box'); k.style.background = c; lg.appendChild(k); });
    lg.appendChild(document.createTextNode('More games'));
    container.appendChild(lg);
  }

  /* ---------------- columns (one series) ---------------- */
  // rows: [{ label, value, tip: [rows], color }]
  function columns(container, rows, opts) {
    opts = opts || {};
    const H = opts.height || 180;
    const { svg, width } = frame(container, H, opts.label || 'Column chart');
    const pad = { l: 34, r: 6, t: 18, b: 22 };
    const max = Math.max(1, ...rows.map(r => r.value));
    const step = niceStep(max, 3), top = Math.ceil(max / step) * step;
    const Y = v => pad.t + (1 - v / top) * (H - pad.t - pad.b);
    for (let v = 0; v <= top + 0.01; v += step) {
      el('line', { x1: pad.l, x2: width - pad.r, y1: Y(v), y2: Y(v), stroke: v === 0 ? COLORS.axis : COLORS.grid }, svg);
      text(svg, pad.l - 6, Y(v) + 4, opts.percent ? Math.round(v * 100) + '%' : fmt(v), { 'text-anchor': 'end' });
    }
    const band = (width - pad.l - pad.r) / rows.length;
    const bw = Math.min(24, Math.max(3, band - 2));
    const every = Math.ceil(rows.length / Math.floor((width - pad.l) / 34));
    rows.forEach((r, i) => {
      const x = pad.l + i * band + (band - bw) / 2;
      const y = Y(r.value), hgt = Y(0) - y;
      if (hgt > 0.5) {
        const rad = Math.min(4, bw / 2, hgt);
        el('path', { d: 'M' + x + ' ' + Y(0) + 'V' + (y + rad) + 'Q' + x + ' ' + y + ' ' + (x + rad) + ' ' + y + 'H' + (x + bw - rad) + 'Q' + (x + bw) + ' ' + y + ' ' + (x + bw) + ' ' + (y + rad) + 'V' + Y(0) + 'Z', fill: r.color || opts.color || COLORS.volume }, svg);
      }
      if (i % every === 0) text(svg, x + bw / 2, H - 6, r.label, { 'text-anchor': 'middle' });
      if (r.highlight) text(svg, x + bw / 2, y - 5, r.highlight, { 'text-anchor': 'middle', fill: COLORS.ink, 'font-weight': 700 });
      const hitR = el('rect', { x: pad.l + i * band, y: pad.t, width: band, height: H - pad.t - pad.b, fill: 'transparent', tabindex: 0 }, svg);
      const go = ev => { hitR.setAttribute('fill', 'rgba(255,255,255,0.06)'); ev && ev.clientX != null ? showTip(ev.clientX, ev.clientY, r.title || r.label, r.tip) : tipAtElement(hitR, r.title || r.label, r.tip); };
      const stop = () => { hitR.setAttribute('fill', 'transparent'); hideTip(); };
      hitR.addEventListener('pointermove', go); hitR.addEventListener('pointerleave', stop);
      hitR.addEventListener('focus', () => go()); hitR.addEventListener('blur', stop);
    });
  }

  /* ---------------- horizontal bars (HTML, one series) ---------------- */
  // rows: [{ label, value, display, sub, color, tip }]
  function hbars(container, rows, opts) {
    opts = opts || {};
    container.textContent = '';
    const max = opts.max || Math.max(1, ...rows.map(r => r.value));
    const list = h('div', 'cw-hbars');
    rows.forEach(r => {
      const row = h('div', 'cw-hbar');
      row.tabIndex = 0;
      const lab = h('div', 'cw-hbar-label');
      lab.appendChild(h('span', 'cw-hbar-name', r.label));
      if (r.sub) lab.appendChild(h('span', 'cw-hbar-sub', r.sub));
      const track = h('div', 'cw-hbar-track');
      const bar = h('div', 'cw-hbar-fill');
      bar.style.width = Math.max(1, r.value / max * 100) + '%';
      bar.style.background = r.color || opts.color || COLORS.volume;
      track.appendChild(bar);
      track.appendChild(h('span', 'cw-hbar-value', r.display != null ? r.display : fmt(r.value)));
      row.appendChild(lab); row.appendChild(track);
      if (r.tip) {
        row.addEventListener('pointermove', ev => showTip(ev.clientX, ev.clientY, r.label, r.tip));
        row.addEventListener('pointerleave', hideTip);
        row.addEventListener('focus', () => tipAtElement(bar, r.label, r.tip));
        row.addEventListener('blur', hideTip);
      }
      list.appendChild(row);
    });
    container.appendChild(list);
  }

  /* ---------------- tall segmented bar: wins / draws / losses ---------------- */
  function wdlBar(container, o, opts) {
    opts = opts || {};
    container.textContent = '';
    const wrap = h('div', 'cw-seg');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', o.w + ' wins, ' + o.d + ' draws, ' + o.l + ' losses');
    const total = o.w + o.d + o.l || 1;
    [['w', 'Wins', COLORS.win], ['d', 'Draws', COLORS.draw], ['l', 'Losses', COLORS.loss]].forEach(([k, name, c]) => {
      if (!o[k]) return;
      const part = h('div', 'cw-seg-part');
      part.style.flex = o[k] + ' 1 0';
      part.style.background = c;
      const share = o[k] / total;
      if (share >= 0.09) part.appendChild(h('span', null, Math.round(share * 100) + '%'));
      part.tabIndex = 0;
      const tipRows = [{ value: fmt(o[k]), label: name.toLowerCase() }, { value: pct(share), label: 'of games' }];
      part.addEventListener('pointermove', ev => showTip(ev.clientX, ev.clientY, name, tipRows));
      part.addEventListener('pointerleave', hideTip);
      part.addEventListener('focus', () => tipAtElement(part, name, tipRows));
      part.addEventListener('blur', hideTip);
      wrap.appendChild(part);
    });
    container.appendChild(wrap);
    if (!opts.noLegend) legend(container, [{ label: 'Wins ' + fmt(o.w), color: COLORS.win }, { label: 'Draws ' + fmt(o.d), color: COLORS.draw }, { label: 'Losses ' + fmt(o.l), color: COLORS.loss }]);
  }

  /* ---------------- share of games by time class ---------------- */
  function classBar(container, classes) {
    container.textContent = '';
    const wrap = h('div', 'cw-seg');
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', classes.map(c => c.label + ' ' + c.games + ' games').join(', '));
    classes.forEach(c => {
      const part = h('div', 'cw-seg-part');
      part.style.flex = c.games + ' 1 0';
      part.style.background = COLORS.cls[c.key];
      if (c.key === 'classical') part.classList.add('on-yellow');
      if (c.share >= 0.12) part.appendChild(h('span', null, Math.round(c.share * 100) + '%'));
      part.tabIndex = 0;
      const rows = [{ value: fmt(c.games), label: 'games' }, { value: pct(c.share), label: 'of your year' }];
      part.addEventListener('pointermove', ev => showTip(ev.clientX, ev.clientY, c.label, rows));
      part.addEventListener('pointerleave', hideTip);
      part.addEventListener('focus', () => tipAtElement(part, c.label, rows));
      part.addEventListener('blur', hideTip);
      wrap.appendChild(part);
    });
    container.appendChild(wrap);
    legend(container, classes.map(c => ({ label: c.label + ' ' + fmt(c.games), color: COLORS.cls[c.key] })));
  }

  /* ---------------- weekday x hour heat grid ---------------- */
  function heatGrid(container, grid) {
    container.textContent = '';
    const width = Math.max(300, container.clientWidth || 600);
    const padL = 34, padT = 4, padB = 18, gap = 2;
    const cell = Math.min(22, Math.floor((width - padL) / 24) - gap);
    const W = padL + 24 * (cell + gap), H = padT + 7 * (cell + gap) + padB;
    const svg = el('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'img', 'aria-label': 'Games by weekday and hour' }, container);
    svg.style.maxWidth = W + 'px';
    const max = Math.max(1, ...[].concat(...grid));
    const order = [1, 2, 3, 4, 5, 6, 0];
    order.forEach((d, row) => {
      text(svg, 0, padT + row * (cell + gap) + cell - 2, DAYS[d], { 'font-size': 10 });
      for (let hr = 0; hr < 24; hr++) {
        const n = grid[d][hr];
        const lvl = n ? Math.min(4, Math.floor(n / max * 5)) : -1;
        el('rect', { x: padL + hr * (cell + gap), y: padT + row * (cell + gap), width: cell, height: cell, rx: 2, fill: lvl < 0 ? COLORS.empty : COLORS.ramp[lvl] }, svg);
      }
    });
    [0, 6, 12, 18].forEach(hr => text(svg, padL + hr * (cell + gap), H - 4, hr === 0 ? '12am' : hr === 12 ? '12pm' : (hr % 12) + (hr < 12 ? 'am' : 'pm'), { 'font-size': 10 }));
    svg.addEventListener('pointermove', ev => {
      const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) * W / r.width, sy = (ev.clientY - r.top) * H / r.height;
      const hr = Math.floor((sx - padL) / (cell + gap)), row = Math.floor((sy - padT) / (cell + gap));
      if (hr < 0 || hr > 23 || row < 0 || row > 6) { hideTip(); return; }
      const d = order[row];
      showTip(ev.clientX, ev.clientY, DAYS[d] + ' ' + hourLabel(hr), [{ value: fmt(grid[d][hr]), label: 'games' }]);
    });
    svg.addEventListener('pointerleave', hideTip);
  }
  function hourLabel(hr) { return (hr % 12 || 12) + (hr < 12 ? 'am' : 'pm'); }

  /* ---------------- table twin for any chart ---------------- */
  function table(headers, rows, caption) {
    const d = h('details', 'cw-table-view');
    d.appendChild(h('summary', null, 'Show as a table'));
    const t = h('table');
    if (caption) t.appendChild(h('caption', null, caption));
    const tr = h('tr');
    headers.forEach(x => tr.appendChild(h('th', null, x)));
    const thead = h('thead'); thead.appendChild(tr); t.appendChild(thead);
    const tb = h('tbody');
    rows.forEach(r => {
      const row = h('tr');
      r.forEach(c => row.appendChild(h('td', null, c == null ? '' : String(c))));
      tb.appendChild(row);
    });
    t.appendChild(tb);
    d.appendChild(t);
    return d;
  }

  CW.charts = { COLORS, MONTHS, DAYS, ratingLines, calendarMonths, columns, hbars, wdlBar, classBar, heatGrid, table, hourLabel, hideTip, showTip };
})(typeof window !== 'undefined' ? window : globalThis);
