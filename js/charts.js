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
  // img: an optional picture shown beside the title
  function showTip(x, y, title, rows, img) {
    const t = tooltip();
    t.textContent = '';
    if (title && img) {
      const head = h('div', 'cw-tip-head');
      const pic = h('img', 'cw-tip-face');
      pic.alt = ''; pic.referrerPolicy = 'no-referrer';
      pic.addEventListener('error', () => pic.remove());
      pic.src = img;
      head.appendChild(pic);
      head.appendChild(h('div', 'cw-tip-title', title));
      t.appendChild(head);
    } else if (title) t.appendChild(h('div', 'cw-tip-title', title));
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

  /* ---------------- style map: two axes, you and the famous players ---------------- */
  // me: { x, y, label, sub, avatar }; others: [{ id, name, x, y, sub, more, avatar, mono, tone }];
  // opts: { labels: [ids to name on the map], accent, compact, max }
  // x and y are z-scores (0 = typical at your level); the map shows about +-2.6.
  // Each player is a small face: their profile picture when there is one, else initials.
  let mapSeq = 0, mapTapHide = false;
  function styleMap(container, me, others, opts) {
    opts = opts || {};
    container.textContent = '';
    const S = 320, pad = opts.compact ? 26 : 30, R = 2.6;
    const P = v => pad + (v + R) / (2 * R) * (S - 2 * pad);
    const IN = R - 0.22; // dots stay inside the frame; anything beyond sits on its edge
    const clamp = v => Math.max(-IN, Math.min(IN, v));
    const X = v => P(v), Y = v => S - P(v);
    const svg = el('svg', { viewBox: '0 0 ' + S + ' ' + S, width: '100%', role: 'img', class: 'cw-stylemap',
      'aria-label': 'Style map: you are ' + (me.x >= 0 ? 'on the wild side' : 'on the steady side') + ' and ' + (me.y >= 0 ? 'on the fast side' : 'on the deep side') + '.' }, container);
    svg.style.maxWidth = (opts.max || 420) + 'px';
    // quadrant tints and names
    const quads = [['The Romantic', 1, -1], ['The Firestarter', 1, 1], ['The Strategist', -1, -1], ['The Hustler', -1, 1]];
    el('rect', { x: pad, y: pad, width: S - 2 * pad, height: S - 2 * pad, rx: 10, fill: 'rgba(255,255,255,0.025)', stroke: COLORS.grid }, svg);
    const qBoxes = [];
    quads.forEach(([name, qx, qy]) => {
      const tx = qx > 0 ? S - pad - 8 : pad + 8, ty = qy > 0 ? pad + 16 : S - pad - 9, qw = (name.length - 4) * 6.4;
      qBoxes.push({ x0: qx > 0 ? tx - qw : tx, x1: qx > 0 ? tx : tx + qw, y0: ty - 9, y1: ty + 2, q: true });
      text(svg, tx, ty, name.replace(/^The /, '').toUpperCase(), { 'text-anchor': qx > 0 ? 'end' : 'start', 'font-size': 9, 'font-weight': 700, 'letter-spacing': '0.08em', fill: '#5d6470' });
    });
    // axes through "typical"
    el('line', { x1: pad, x2: S - pad, y1: Y(0), y2: Y(0), stroke: COLORS.axis, 'stroke-dasharray': '3 4' }, svg);
    el('line', { y1: pad, y2: S - pad, x1: X(0), x2: X(0), stroke: COLORS.axis, 'stroke-dasharray': '3 4' }, svg);
    el('circle', { cx: X(0), cy: Y(0), r: (S - 2 * pad) / (2 * R) * 0.5, fill: 'none', stroke: COLORS.grid, 'stroke-dasharray': '2 3' }, svg);
    const lx = pad - 12, rx = S - pad + 12;
    text(svg, lx, Y(0), 'Steady', { 'font-size': 10, 'text-anchor': 'middle', transform: 'rotate(-90 ' + lx + ' ' + Y(0) + ')' });
    text(svg, rx, Y(0), 'Wild', { 'font-size': 10, 'text-anchor': 'middle', transform: 'rotate(90 ' + rx + ' ' + Y(0) + ')' });
    text(svg, X(0), pad - 9, 'Fast', { 'font-size': 10, 'text-anchor': 'middle' });
    text(svg, X(0), S - pad + 18, 'Deep', { 'font-size': 10, 'text-anchor': 'middle' });
    // famous players
    const DOT = 7, DOT_ON = 8, ME = 9; // radii: everyone, the named matches, you
    const named = new Set(); // players whose name made it onto the map
    const hits = [], boxes = [], later = [];
    const mx = X(clamp(me.x)), my = Y(clamp(me.y)), acc = opts.accent || COLORS.ink;
    const defs = el('defs', {}, svg), uid = 'cwm' + (++mapSeq);
    let clipN = 0;
    // a face: tinted disc with initials, the picture on top (it falls back to the initials if it fails)
    const disc = (cx, cy, r, o, ring, ringW) => {
      el('circle', { cx: cx, cy: cy, r: r + 1.2, fill: COLORS.surface }, svg);
      const base = el('circle', { cx: cx, cy: cy, r: r, fill: o.tone || '#8a919c' }, svg);
      if (o.fill) base.style.fill = o.fill; // a CSS colour such as var(--acc)
      if (o.mono) text(svg, cx, cy + r * 0.34, o.mono, { 'text-anchor': 'middle', 'font-size': (r * 0.92).toFixed(1), 'font-weight': 700, fill: '#fff' });
      if (o.avatar) {
        const id = uid + '-' + (clipN++);
        el('circle', { cx: cx, cy: cy, r: r }, el('clipPath', { id: id }, defs));
        const img = el('image', { x: cx - r, y: cy - r, width: 2 * r, height: 2 * r, href: o.avatar, preserveAspectRatio: 'xMidYMid slice', 'clip-path': 'url(#' + id + ')' }, svg);
        img.addEventListener('error', () => img.remove());
      }
      const rg = el('circle', { cx: cx, cy: cy, r: r, fill: 'none', 'stroke-width': ringW }, svg);
      rg.style.stroke = ring;
    };
    const lines = []; // leader lines already placed
    const over = (b, o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0;
    // does line l pass through box o? (sampled every 2 px, ignoring its first `skip` px)
    const through = (l, o, skip) => {
      const len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1), n = Math.max(1, Math.ceil(len / 2));
      for (let i = 0; i <= n; i++) {
        if (len * i / n < skip) continue;
        const x = l.x1 + (l.x2 - l.x1) * i / n, y = l.y1 + (l.y2 - l.y1) * i / n;
        if (x > o.x0 && x < o.x1 && y > o.y0 && y < o.y1) return true;
      }
      return false;
    };
    const turn = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const cross = (a, c) => turn(a.x1, a.y1, a.x2, a.y2, c.x1, c.y1) * turn(a.x1, a.y1, a.x2, a.y2, c.x2, c.y2) < 0 &&
      turn(c.x1, c.y1, c.x2, c.y2, a.x1, a.y1) * turn(c.x1, c.y1, c.x2, c.y2, a.x2, a.y2) < 0;
    // soft: the quadrant names may be covered when there is no other room
    const hit = (b, soft) => boxes.some(o => !(soft && o.q) && over(b, o)) || lines.some(l => through(l, b, 0));
    // every dot is an obstacle for the names
    const mb = ME + 1.5, meBox = { x0: mx - mb, x1: mx + mb, y0: my - mb, y1: my + mb }, dotBox = {}, db = DOT + 1;
    boxes.push(...qBoxes, meBox,
      { x0: X(0) - 16, x1: X(0) + 16, y0: pad - 20, y1: pad - 4 }, { x0: X(0) - 16, x1: X(0) + 16, y0: S - pad + 6, y1: S - pad + 22 }); // "Fast" and "Deep"
    (others || []).forEach(o => { const cx = X(clamp(o.x)), cy = Y(clamp(o.y)); boxes.push(dotBox[o.id] = { x0: cx - db, x1: cx + db, y0: cy - db, y1: cy + db }); });
    const meName = me.label || 'You', mw = meName.length * 7 + 4;
    const meAt = [[mx, my - ME - 6, 'middle'], [mx, my + ME + 15, 'middle'], [mx + ME + 5, my + 4, 'start'], [mx - ME - 5, my + 4, 'end']].map(([x, y, anchor]) => {
      const x0 = anchor === 'middle' ? x - mw / 2 : anchor === 'start' ? x : x - mw;
      return { x: x, y: y, anchor: anchor, box: { x0: x0, x1: x0 + mw, y0: y - 11, y1: y + 2 } };
    }).find(c => c.box.y0 > 2 && c.box.y1 < S - 2 && c.box.x0 > 2 && c.box.x1 < S - 2 && !hit(c.box)) || { x: mx, y: my < pad + 30 ? my + ME + 15 : my - ME - 6, anchor: 'middle', box: null };
    if (meAt.box) boxes.push(meAt.box);
    // a name goes beside its dot, nudged up or down (and, in a crowd, a step farther out) until it
    // clears the names already placed; the nearest free spot wins. A name off its dot, or for a dot
    // hidden under yours, gets a thin leader line, which may not run through another dot, name or line
    // (the faint quadrant names excepted).
    const spots = [], gap0 = DOT_ON + 4;
    [gap0, gap0 + 15, gap0 + 31].forEach(gap => [0, 12, -12, 24, -24, 36, -36, 48, -48].forEach(dy => spots.push({ gap: gap, dy: dy, cost: Math.abs(dy) + (gap - gap0) * 1.2 })));
    spots.sort((a, b) => a.cost - b.cost);
    const place = (id, cx, cy, name) => {
      const w = name.length * 5.9, pref = cx > S - pad - w - 14, under = Math.hypot(cx - mx, cy - my) <= ME + 3;
      for (const soft of [false, true]) {
        for (const s of spots) {
          for (const left of [pref, !pref]) {
            const x0 = left ? cx - s.gap - w : cx + s.gap;
            const b = { x0: x0, x1: x0 + w, y0: cy + s.dy - 8, y1: cy + s.dy + 4 };
            if (b.y0 < pad + 2 || b.y1 > S - pad - 2 || b.x0 < 4 || b.x1 > S - 4) continue;
            if (hit(b, soft)) continue;
            const ax = left ? cx - s.gap : cx + s.gap;
            const l = (s.dy || s.gap > gap0 || under) ?{ x1: cx, y1: cy, x2: ax + (left ? 2 : -2), y2: cy + s.dy } : null;
            if (l && (lines.some(m => cross(l, m)) ||
              boxes.some(o => o !== dotBox[id] && !(under && o === meBox) && !o.q && through(l, o, 4)))) continue;
            boxes.push(b);
            if (l) lines.push(l);
            return { x: ax, y: cy + s.dy + 4, anchor: left ? 'end' : 'start', line: l };
          }
        }
      }
      return null;
    };
    // named players get the first pick of label spots, best match first; a name with no clean spot is
    // left off (the list beside the map still has it) and its dot drawn like the rest
    const order = opts.labels || [];
    order.forEach(id => {
      const o = (others || []).find(q => q.id === id);
      if (!o) return;
      const at = place(o.id, X(clamp(o.x)), Y(clamp(o.y)), o.name);
      if (at) { later.push([at, o.name]); named.add(id); }
    });
    // the halo under you goes first, so nearby faces stay visible on top of it
    el('circle', { cx: mx, cy: my, r: ME + 8, opacity: 0.18, class: 'cw-me-halo' }, svg).style.fill = acc;
    // named faces are drawn last, on top, with a light ring
    (others || []).slice().sort((a, b) => (order.indexOf(a.id) + 1 || 1e9) - (order.indexOf(b.id) + 1 || 1e9)).reverse().forEach(o => {
      const cx = X(clamp(o.x)), cy = Y(clamp(o.y)), on = named.has(o.id);
      disc(cx, cy, on ? DOT_ON : DOT, o, on ? COLORS.ink : 'rgba(255,255,255,0.22)', on ? 1.6 : 1);
      hits.push({ cx: cx, cy: cy, title: o.name, img: o.avatar, rows: (o.sub ? [{ value: '', label: o.sub }] : []).concat(o.more ? [{ value: '', label: o.more }] : []) });
    });
    // leader lines start at the edge of the face
    later.forEach(([at]) => {
      if (!at.line) return;
      const l = at.line, len = Math.hypot(l.x2 - l.x1, l.y2 - l.y1) || 1, r0 = DOT_ON + 1;
      if (len <= r0) return;
      el('line', { x1: l.x1 + (l.x2 - l.x1) / len * r0, y1: l.y1 + (l.y2 - l.y1) / len * r0, x2: l.x2, y2: l.y2, stroke: COLORS.ink, 'stroke-opacity': 0.45, 'stroke-width': 1 }, svg);
    });
    later.forEach(([at, name]) => text(svg, at.x, at.y, name, { 'text-anchor': at.anchor, 'font-size': 10.5, 'font-weight': 600, fill: COLORS.ink, 'paint-order': 'stroke', stroke: COLORS.surface, 'stroke-width': 3 }));
    // you, on top: your own picture in your colour's ring, or a plain dot
    disc(mx, my, ME, { fill: acc, avatar: me.avatar }, acc, me.avatar ? 2.5 : 0);
    text(svg, meAt.x, meAt.y, meName, { 'text-anchor': meAt.anchor, 'font-size': 11.5, 'font-weight': 800, fill: COLORS.ink, 'paint-order': 'stroke', stroke: COLORS.surface, 'stroke-width': 3 });
    hits.push({ cx: mx, cy: my, title: me.label || 'You', img: me.avatar, rows: me.sub ? [{ value: '', label: me.sub }] : [] });
    // hover (or tap): the nearest face, plus anyone stacked right on top of it
    const show = ev => {
      const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) * S / r.width, sy = (ev.clientY - r.top) * S / r.height;
      let best = null, bd = 14 * 14;
      hits.forEach(hh => { const d = (hh.cx - sx) ** 2 + (hh.cy - sy) ** 2; if (d < bd) { bd = d; best = hh; } });
      if (!best) { hideTip(); return; }
      const stacked = hits.filter(hh => hh !== best && Math.hypot(hh.cx - best.cx, hh.cy - best.cy) < DOT);
      showTip(ev.clientX, ev.clientY, best.title, best.rows.concat(stacked.length ? [{ value: '', label: 'Right here too: ' + stacked.map(hh => hh.title).join(', ') }] : []), best.img);
    };
    svg.addEventListener('pointermove', show);
    svg.addEventListener('pointerdown', show);
    // a finger lifting off is not "leaving": a tapped name stays up until the next tap elsewhere or a scroll
    svg.addEventListener('pointerleave', ev => { if (ev.pointerType !== 'touch') hideTip(); });
    if (!mapTapHide) {
      mapTapHide = true;
      document.addEventListener('pointerdown', ev => { if (!(ev.target.closest && ev.target.closest('.cw-stylemap'))) hideTip(); }, true);
      window.addEventListener('scroll', hideTip, { passive: true, capture: true });
    }
    return svg;
  }

  CW.charts = { COLORS, MONTHS, DAYS, ratingLines, calendarMonths, columns, hbars, wdlBar, classBar, heatGrid, table, hourLabel, hideTip, showTip, styleMap };
})(typeof window !== 'undefined' ? window : globalThis);
