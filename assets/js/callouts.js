/**
 * callouts.js [B7] - Bubble callout sensor di atas scene 3D.
 * Global: window.Kandang_AyamCallouts { init(overlayEl), update(payload) }
 * Tanpa fetch. Data hanya dari update(). Posisi dari Kandang_Ayam3D.getAnchors().
 */
(function (global) {
  'use strict';

  // ---------- Konstanta ----------
  var KEYS = ['temperature', 'humidity', 'ammonia', 'water', 'feed', 'disinfectant', 'fan'];

  // Meta tiap sensor: ikon, label, unit bawaan, jumlah desimal
  var META = {
    temperature:  {  label: 'Suhu',        unit: '°C',  dec: 1 },
    humidity:     {  label: 'Kelembapan',  unit: '%',   dec: 1 },
    ammonia:      {  label: 'Amonia',      unit: 'ppm', dec: 1 },
    water:        {  label: 'Air Minum',   unit: '%',   dec: 0 },
    feed:         {  label: 'Pakan',       unit: '%',   dec: 0 },
    disinfectant: {  label: 'Disinfektan', unit: '%',   dec: 0 },
    fan:          {  label: 'Exhaust Fan', unit: '%',   dec: 0 }
  };

  // Offset tetap (piksel) dari anchor ke PUSAT bubble. Tiap sensor beda arah.
  var OFFSETS = {
    temperature:  { dx: -42, dy: -38 },
    humidity:     { dx:  42, dy: -38 },
    ammonia:      { dx: -48, dy:  28 },
    water:        { dx:  38, dy: -40 },
    feed:         { dx:   0, dy: -46 },
    disinfectant: { dx: -40, dy: -38 },
    fan:          { dx:  40, dy:  32 }
  };

  var STATUSES = ['normal', 'warning', 'critical', 'offline', 'unknown'];
  var STATUS_LABEL = {
    normal: 'Normal', warning: 'Waspada', critical: 'Kritis',
    offline: 'Offline', unknown: 'Tak diketahui'
  };

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var PAD = 6;            // jarak minimum bubble ke tepi overlay
  var GAP = 6;            // jarak antar bubble saat menghindari tabrakan
  var TAIL_GAP = 2;       // garis mulai sedikit di luar ekor
  var ARROW_GAP = 5;      // ujung panah berhenti sebelum titik anchor
  var COMPACT_SCALE = 0.6; // skala offset pada layar kecil

  var mqCompact = global.matchMedia ? global.matchMedia('(max-width: 640px)') : null;

  var state = null;    // state instance aktif
  var pending = null;  // payload yang datang sebelum init()

  // ---------- Util DOM ----------
  function h(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function s(tag, attrs) {
    var e = document.createElementNS(SVG_NS, tag);
    for (var k in attrs) { if (attrs.hasOwnProperty(k)) e.setAttribute(k, attrs[k]); }
    return e;
  }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function f1(n) { return n.toFixed(1); }

  // ---------- Buat elemen ----------
  function buildItem(st, key) {
    var meta = META[key];

    // Bubble (wrapper tanpa background) -> ekor + kartu
    var bubble = h('div', 'kc-bubble kc-hidden kc-st-unknown');
    bubble.setAttribute('role', 'button');
    bubble.setAttribute('tabindex', '0');
    bubble.setAttribute('data-sensor', key);

    var tail = h('div', 'kc-tail');
    var card = h('div', 'kc-card');
    var head = h('div', 'kc-head');
    var icon = h('span', 'kc-icon');
    if (window.Kandang_AyamIcons) icon.innerHTML = Kandang_AyamIcons.get(key);
    icon.setAttribute('aria-hidden', 'true');
    var label = h('span', 'kc-label', window.Kandang_AyamI18n ? Kandang_AyamI18n.sensor(key) : meta.label);
    head.appendChild(icon);
    head.appendChild(label);

    var main = h('div', 'kc-main');
    var num = h('span', 'kc-num', '—');
    var unit = h('span', 'kc-unit', meta.unit);
    main.appendChild(num);
    main.appendChild(unit);

    var badge = h('span', 'kc-badge', STATUS_LABEL.unknown);
    var info = h('div', 'kc-info', '');

    card.appendChild(head);
    card.appendChild(main);
    card.appendChild(badge);
    card.appendChild(info);
    bubble.appendChild(tail);
    bubble.appendChild(card);
    st.overlay.appendChild(bubble);

    // Garis SVG: garis + titik di anchor
    var g = s('g', { 'class': 'kc-link kc-hidden kc-st-unknown' });
    var line = s('line', { 'class': 'kc-line', 'marker-end': 'url(#kc-arrow-unknown)', x1: 0, y1: 0, x2: 0, y2: 0 });
    var ring = s('circle', { 'class': 'kc-ring', r: 5, cx: 0, cy: 0 });
    var dot = s('circle', { 'class': 'kc-dot', r: 4.5, cx: 0, cy: 0 });
    g.appendChild(line);
    g.appendChild(ring);
    g.appendChild(dot);
    st.svg.appendChild(g);

    var item = {
      key: key, el: bubble, tail: tail, card: card, num: num, unit: unit,
      badge: badge, info: info, g: g, line: line, ring: ring, dot: dot,
      status: 'unknown', w: 0, h: 0, hidden: true, rendered: false
    };

    function pick() { select(st, key); }
    bubble.addEventListener('click', pick);
    bubble.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(); }
    });
    return item;
  }

  function buildMarkers(svg) {
    var defs = s('defs', {});
    STATUSES.forEach(function (st) {
      var m = s('marker', {
        id: 'kc-arrow-' + st, viewBox: '0 0 10 10', refX: 9, refY: 5,
        markerWidth: 6, markerHeight: 6, orient: 'auto', markerUnits: 'userSpaceOnUse'
      });
      m.appendChild(s('path', { d: 'M0,0 L10,5 L0,10 z', 'class': 'kc-arrow-fill kc-st-' + st }));
      defs.appendChild(m);
    });
    svg.appendChild(defs);
  }

  // ---------- Pilih / klik ----------
  function select(st, key) {
    KEYS.forEach(function (k) {
      st.items[k].el.classList.toggle('kc-selected', k === key);
    });
    document.dispatchEvent(new CustomEvent('Kandang_Ayam:select', { detail: { sensor: key } }));
    if (global.Kandang_Ayam3D && typeof global.Kandang_Ayam3D.highlight === 'function') {
      global.Kandang_Ayam3D.highlight(key);
    }
  }

  // ---------- Render isi bubble ----------
  function setStatusClass(item, status) {
    if (item.status === status) return;
    var old = 'kc-st-' + item.status, nu = 'kc-st-' + status;
    item.el.classList.remove(old); item.el.classList.add(nu);
    item.g.classList.remove(old); item.g.classList.add(nu);
    item.line.setAttribute('marker-end', 'url(#kc-arrow-' + status + ')');
    item.status = status;
  }

  function LB(item) { var m = META[item.key]; return window.Kandang_AyamI18n ? Kandang_AyamI18n.sensor(item.key) : m.label; }
  function TX(k, d) { return window.Kandang_AyamI18n ? Kandang_AyamI18n.t(k) : d; }
  function renderItem(item, sObj, forceOffline) {
    var key = item.key, meta = META[key];
    var raw = forceOffline ? 'offline' : (sObj && sObj.status);
    var status = STATUSES.indexOf(raw) >= 0 ? raw : 'unknown';
    var offline = status === 'offline';

    // Nilai utama
    var v = sObj ? sObj.value : null;
    var numText = (offline || !isNum(v)) ? '—' : v.toFixed(meta.dec);
    var unitText = (sObj && sObj.unit) || meta.unit;

    // Info tambahan
    var infoText = '';
    if (offline) {
      infoText = TX('no_data', 'Tidak ada data');
    } else if (key === 'water' || key === 'feed' || key === 'disinfectant') {
      infoText = TX('dist', 'jarak') + ' ' + (sObj && isNum(sObj.distance_cm) ? f1(sObj.distance_cm) : '—') + ' cm';
    } else if (key === 'fan') {
      var rpm = sObj && isNum(sObj.rpm) ? Math.round(sObj.rpm) : '—';
      infoText = 'RPM ' + rpm + ' · ' + ((sObj && sObj.state) || 'unknown');
    }

    // Animasi kecil bila nilai berubah (bukan render pertama)
    if (item.num.textContent !== numText) {
      item.num.textContent = numText;
      if (item.rendered) {
        item.num.classList.remove('kc-pop');
        void item.num.offsetWidth; // restart animasi
        item.num.classList.add('kc-pop');
      }
    }
    if (item.unit.textContent !== unitText) item.unit.textContent = unitText;
    if (item.info.textContent !== infoText) item.info.textContent = infoText;

    var badgeText = window.Kandang_AyamI18n ? Kandang_AyamI18n.status(status) : STATUS_LABEL[status];
    if (item.badge.textContent !== badgeText) item.badge.textContent = badgeText;

    setStatusClass(item, status);
    item.el.classList.toggle('kc-critical', status === 'critical');
    item.el.setAttribute('aria-label',
      LB(item) + ': ' + (numText === '—' ? TX('no_data', 'Tidak ada data').toLowerCase() : numText + ' ' + unitText) + ', ' + badgeText);
    item.el.title = LB(item) + ': ' + (numText === '—' ? TX('no_data', 'Tidak ada data').toLowerCase() : numText + ' ' + unitText) +
      ' · ' + badgeText + (infoText ? ' · ' + infoText : '');
    item.rendered = true;
  }

  function applyPayload(st, payload) {
    var sensors = (payload && payload.sensors) || {};
    var forceOffline = !!(payload && payload.device && payload.device.online === false);
    KEYS.forEach(function (k) { renderItem(st.items[k], sensors[k], forceOffline); });
    st.dirty = true; // ukuran bubble mungkin berubah -> ukur ulang di frame berikut
  }

  // ---------- Posisi per frame ----------
  function setHidden(item, hidden) {
    if (item.hidden === hidden) return;
    item.hidden = hidden;
    item.el.classList.toggle('kc-hidden', hidden);
    item.g.classList.toggle('kc-hidden', hidden);
  }

  function measure(st) {
    st.compact = !!(mqCompact && mqCompact.matches);
    KEYS.forEach(function (k) {
      var it = st.items[k];
      it.w = it.el.offsetWidth;
      it.h = it.el.offsetHeight;
    });
    st.dirty = false;
  }

  function clamp(v, lo, hi) { return hi < lo ? lo : Math.max(lo, Math.min(hi, v)); }

  function overlaps(x, y, w, h, r) {
    return x < r.x + r.w + GAP && x + w + GAP > r.x && y < r.y + r.h + GAP && y + h + GAP > r.y;
  }

  function frame(st) {
    if (!st.active || state !== st) return;
    var W = st.overlay.clientWidth, H = st.overlay.clientHeight;
    if (st.dirty) measure(st);

    var anchors = {};
    try {
      if (global.Kandang_Ayam3D && typeof global.Kandang_Ayam3D.getAnchors === 'function') {
        anchors = global.Kandang_Ayam3D.getAnchors() || {};
      }
    } catch (e) { anchors = {}; }

    var scale = st.compact ? COMPACT_SCALE : 1;
    var placed = [];

    KEYS.forEach(function (key) {
      var it = st.items[key];
      var a = anchors[key];
      if (!a || !a.visible || !isNum(a.x) || !isNum(a.y) || W === 0 || H === 0 || !it.w) {
        setHidden(it, true);
        return;
      }
      var w = it.w, hh = it.h, off = OFFSETS[key];
      var x = a.x + off.dx * scale - w / 2;
      var y = a.y + off.dy * scale - hh / 2;
      x = clamp(x, PAD, W - w - PAD);
      y = clamp(y, PAD, H - hh - PAD);

      // Hindari tabrakan sederhana: geser vertikal searah offset bubble
      var dir = off.dy >= 0 ? 1 : -1;
      for (var i = 0; i < 8; i++) {
        var hit = null;
        for (var j = 0; j < placed.length; j++) {
          if (overlaps(x, y, w, hh, placed[j])) { hit = placed[j]; break; }
        }
        if (!hit) break;
        y = dir > 0 ? hit.y + hit.h + GAP : hit.y - hh - GAP;
        y = clamp(y, PAD, H - hh - PAD);
      }
      placed.push({ x: x, y: y, w: w, h: hh });

      it.el.style.transform = 'translate(' + f1(x) + 'px,' + f1(y) + 'px)';
      setHidden(it, false);

      // Garis & ekor: dari tepi bubble menuju anchor
      var cx = x + w / 2, cy = y + hh / 2;
      var dx = a.x - cx, dy = a.y - cy;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var tx = dx !== 0 ? (w / 2) / Math.abs(dx) : Infinity;
      var ty = dy !== 0 ? (hh / 2) / Math.abs(dy) : Infinity;
      var t = Math.min(tx, ty);
      var drawLink = dist > 0 && t < 1 && (dist - dist * t) > (TAIL_GAP + ARROW_GAP + 4);

      if (!drawLink) {
        it.tail.style.display = 'none';
        it.line.style.display = 'none';
        it.dot.setAttribute('cx', f1(a.x)); it.dot.setAttribute('cy', f1(a.y));
        return;
      }
      var ux = dx / dist, uy = dy / dist;
      var ex = cx + dx * t, ey = cy + dy * t; // titik tepi bubble

      it.tail.style.display = '';
      it.tail.style.left = f1(ex - x) + 'px';
      it.tail.style.top = f1(ey - y) + 'px';
      it.tail.style.transform = 'translate(-50%,-50%) rotate(' + f1(Math.atan2(dy, dx) * 180 / Math.PI + 45) + 'deg)';

      it.line.style.display = '';
      it.line.setAttribute('x1', f1(ex + ux * TAIL_GAP));
      it.line.setAttribute('y1', f1(ey + uy * TAIL_GAP));
      it.line.setAttribute('x2', f1(a.x - ux * ARROW_GAP));
      it.line.setAttribute('y2', f1(a.y - uy * ARROW_GAP));
      it.dot.setAttribute('cx', f1(a.x));
      it.dot.setAttribute('cy', f1(a.y));
      it.dot.setAttribute('cx', f1(a.x)); it.dot.setAttribute('cy', f1(a.y));
      it.ring.setAttribute('cx', f1(a.x)); it.ring.setAttribute('cy', f1(a.y));
      it.dot.setAttribute('cx', f1(a.x));
      it.dot.setAttribute('cy', f1(a.y));
      it.ring.setAttribute('cx', f1(a.x));
      it.ring.setAttribute('cy', f1(a.y));
      return;
    });
  }

  // ---------- API publik ----------
  function destroy() {
    if (!state) return;
    state.active = false;
    if (state.ro) state.ro.disconnect();
    global.removeEventListener('resize', state.onResize);
    if (state.svg.parentNode) state.svg.parentNode.removeChild(state.svg);
    KEYS.forEach(function (k) {
      var el = state.items[k].el;
      if (el.parentNode) el.parentNode.removeChild(el);
    });
    state = null;
  }

  function init(overlayEl) {
    if (!overlayEl) { console.error('Kandang_AyamCallouts.init: overlayEl tidak ada'); return; }
    destroy();

    overlayEl.classList.add('kc-overlay');

    var st = { overlay: overlayEl, items: {}, dirty: true, compact: false, active: true, ro: null };
    st.svg = s('svg', { 'class': 'kc-svg', 'aria-hidden': 'true' });
    buildMarkers(st.svg);
    overlayEl.appendChild(st.svg);
    KEYS.forEach(function (k) { st.items[k] = buildItem(st, k); });

    st.onResize = function () { st.dirty = true; };
    global.addEventListener('resize', st.onResize);
    if (global.ResizeObserver) {
      st.ro = new ResizeObserver(st.onResize);
      st.ro.observe(overlayEl);
    }
    state = st;

    // Pasang loop render: pakai onFrame milik scene 3D, fallback rAF
    var tick = function () { frame(st); };
    if (global.Kandang_Ayam3D && typeof global.Kandang_Ayam3D.onFrame === 'function') {
      global.Kandang_Ayam3D.onFrame(tick);
    } else {
      (function loop() {
        if (!st.active) return;
        tick();
        global.requestAnimationFrame(loop);
      })();
    }

    if (pending) { applyPayload(st, pending); }
    frame(st);
  }

  function update(payload) {
    pending = payload;
    if (!state) return; // akan diterapkan saat init()
    applyPayload(state, payload);
  }

  global.Kandang_AyamCallouts = { init: init, update: update };
})(window);