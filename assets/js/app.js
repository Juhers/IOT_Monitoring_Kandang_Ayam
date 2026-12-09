// Orkestrasi dashboard Smart Kandang Ayam
(function () {
  'use strict';
  var CFG = window.Kandang_Ayam_CONFIG || {};
  var ORDER = ['temperature', 'humidity', 'ammonia', 'water', 'feed', 'disinfectant', 'fan'];
  var META = {
    temperature: { label: 'Suhu', unit: '°C' }, humidity: { label: 'Kelembapan', unit: '%' },
    ammonia: { label: 'Amonia', unit: 'ppm' }, water: { label: 'Air Minum', unit: '%' },
    feed: { label: 'Pakan', unit: '%' }, disinfectant: { label: 'Disinfektan', unit: '%' },
    fan: { label: 'Exhaust Fan', unit: '%' }
  };
  var BARS = { water: 1, feed: 1, disinfectant: 1 };
  var STATUS_TEXT = { normal: 'Normal', warning: 'Peringatan', critical: 'Kritis', unknown: 'Tidak diketahui', offline: 'Offline' };
  var FAN_TEXT = { running: 'Berjalan', off: 'Mati', fault: 'Gangguan', unknown: 'Tidak diketahui' };
  var SEV_TEXT = { warning: 'Peringatan', critical: 'Kritis' };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var ALERT_REFRESH_MS = 15000;

  var state = { range: '1h', sensor: 'temperature', alertFilter: 'all' };
  var cards = {};

  function T(k) { return window.Kandang_AyamI18n ? Kandang_AyamI18n.t(k) : k; }
  function LBL(k) { return window.Kandang_AyamI18n ? Kandang_AyamI18n.sensor(k) : ((META[k] && META[k].label) || k); }
  var lastPayload = null;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function safe(fn) { try { fn(); } catch (e) { console.error('[Kandang_Ayam]', e); } }

  // "2026-12-09 10:00:03" -> "09 Des 2026 10:00:03"
  function fmtTime(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(s || '');
    var MN = window.Kandang_AyamI18n ? Kandang_AyamI18n.months() : MONTHS;
    return m ? m[3] + ' ' + MN[+m[2] - 1] + ' ' + m[1] + ' ' + m[4] + ':' + m[5] + ':' + m[6] : '-';
  }
  function fmtNum(k, v) {
    if (v === null || v === undefined || isNaN(v)) return '–';
    return k === 'fan' ? String(Math.round(v)) : Number(v).toFixed(1);
  }

  /* ---------- kartu sensor ---------- */
  function buildCards() {
    var wrap = $('cards');
    ORDER.forEach(function (k) {
      var root = el('article', 'card');
      root.dataset.sensor = k;
      root.dataset.status = 'unknown';
      root.tabIndex = 0;
      root.setAttribute('role', 'button');
      root.setAttribute('aria-label', T('view_chart') + LBL(k));

      var head = el('div', 'card-head');
      var name = el('span', 'card-name', LBL(k));
      var badge = el('span', 'badge', T('waiting_badge'));
      var ttl = el('span', 'card-title'), ic = el('span', 'card-ico');
      if (window.Kandang_AyamIcons) ic.innerHTML = Kandang_AyamIcons.get(k);
      ttl.appendChild(ic); ttl.appendChild(name); head.appendChild(ttl); head.appendChild(badge);

      var val = el('div', 'card-value');
      var num = el('span', 'num', '–');
      var unit = el('span', 'unit', META[k].unit);
      val.appendChild(num); val.appendChild(unit);

      root.appendChild(head); root.appendChild(val);
      var fill = null;
      if (BARS[k]) {
        var bar = el('div', 'bar');
        bar.setAttribute('aria-hidden', 'true');
        fill = el('i');
        bar.appendChild(fill); root.appendChild(bar);
      }
      var meta = el('div', 'card-meta', '');
      root.appendChild(meta);

      var pick = function () { document.dispatchEvent(new CustomEvent('Kandang_Ayam:select', { detail: { sensor: k } })); };
      root.addEventListener('click', pick);
      root.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      root.addEventListener('mouseenter', function () { if (window.Kandang_Ayam3D) safe(function () { Kandang_Ayam3D.highlight(k); }); });
      root.addEventListener('mouseleave', function () { if (window.Kandang_Ayam3D) safe(function () { Kandang_Ayam3D.highlight(null); }); });

      cards[k] = { root: root, name: name, badge: badge, num: num, unit: unit, fill: fill, meta: meta };
      wrap.appendChild(root);
    });
  }

  function updateCard(k, s, offline) {
    var c = cards[k];
    if (!c || !s) return;
    var st = offline ? 'offline' : (s.status || 'unknown');
    c.root.dataset.status = st;
    c.badge.textContent = window.Kandang_AyamI18n ? Kandang_AyamI18n.status(st) : (STATUS_TEXT[st] || st);
    c.name.textContent = LBL(k);
    c.root.setAttribute('aria-label', T('view_chart') + LBL(k));
    c.unit.textContent = s.unit || META[k].unit;
    c.num.textContent = fmtNum(k, s.value);
    if (c.fill) c.fill.style.width = (s.value === null || s.value === undefined ? 0 : Math.max(0, Math.min(100, s.value))) + '%';
    var meta = '';
    if (k === 'fan') {
      meta = Kandang_AyamI18n.fan(s.state in FAN_TEXT ? s.state : 'unknown');
      if (s.rpm !== null && s.rpm !== undefined) meta += ', ' + s.rpm + ' rpm';
    } else if (BARS[k] && s.distance_cm !== null && s.distance_cm !== undefined) {
      meta = T('sensor_dist') + Number(s.distance_cm).toFixed(1) + ' cm';
    }
    c.meta.textContent = meta;
  }

  /* ---------- header ---------- */
  function setConn(online, text) {
    $('conn').dataset.online = online;
    $('conn-text').textContent = text;
  }

  function onData(p) {
    if (!p || !p.sensors) return;
    lastPayload = p;
    $('banner').hidden = true;
    var offline = !(p.device && p.device.online);
    setConn(offline ? 'false' : 'true', offline ? T('offline') : T('online'));
    var lu = $('last-update');
    if (lu) {
      lu.textContent = T('updated') + ' ' + fmtTime(p.server_time);
      lu.title = p.device && p.device.last_seen ? 'Data terakhir dari perangkat: ' + fmtTime(p.device.last_seen) + ' WITA' : '';
    }
    var n = p.open_alerts || 0;
    var ac = $('alert-count'), ach = $('alert-chip');
    if (ac) ac.textContent = n;
    if (ach) ach.dataset.has = n > 0 ? '1' : '0';

    ORDER.forEach(function (k) { updateCard(k, p.sensors[k], offline); });
    var cnt = { normal: 0, warning: 0, critical: 0, offline: 0 };
    ORDER.forEach(function (k) {
      var s = p.sensors[k], st = offline || !s ? 'offline' : (s.status || 'unknown');
      cnt[st === 'normal' || st === 'warning' || st === 'critical' ? st : 'offline']++;
    });
    Object.keys(cnt).forEach(function (k) { var e = $('sum-' + k); if (e) e.textContent = cnt[k]; });

    if (window.Kandang_AyamCallouts) safe(function () { Kandang_AyamCallouts.update(p); });
    if (window.Kandang_Ayam3D) {
      safe(function () {
        ORDER.forEach(function (k) {
          var s = p.sensors[k];
          if (s) Kandang_Ayam3D.setSensorStatus(k, offline ? 'offline' : (s.status || 'unknown'));
        });
        var f = p.sensors.fan;
        // kipas tidak diputar di 3D jika perangkat offline / nilai kosong
        Kandang_Ayam3D.setFanSpeed(!offline && f && f.value !== null && f.value !== undefined ? f.value : 0);
      });
    }
  }

  function onError(e) {
    var b = $('banner');
    b.textContent = T('banner') + (e && e.message ? ' (' + e.message + ')' : '');
    b.hidden = false;
    setConn('false', T('disconnected'));
  }

  /* ---------- grafik ---------- */
  function selectSensor(key, scroll) {
    if (!META[key]) return;
    state.sensor = key;
    $('sensor-select').value = key;
    if (window.Kandang_AyamCharts) safe(function () { Kandang_AyamCharts.show(key, state.range); });
    if (scroll) $('chart-panel').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  function buildControls() {
    var sel = $('sensor-select');
    ORDER.forEach(function (k) {
      var o = el('option', '', LBL(k)); o.dataset.key = k;
      o.value = k;
      sel.appendChild(o);
    });
    sel.value = state.sensor;
    sel.addEventListener('change', function () { selectSensor(sel.value, false); });

    $('range-group').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-range]');
      if (!b) return;
      state.range = b.dataset.range;
      Array.prototype.forEach.call($('range-group').children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      selectSensor(state.sensor, false);
    });

    $('alert-filter').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-status]');
      if (!b) return;
      state.alertFilter = b.dataset.status;
      Array.prototype.forEach.call($('alert-filter').children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      loadAlerts();
    });
  }

  /* ---------- tabel alert ---------- */
  function emptyRow(text) {
    var tr = el('tr'), td = el('td', 'empty', text);
    td.colSpan = 6; tr.appendChild(td);
    return tr;
  }
  function renderAlerts(list) {
    var body = $('alert-body');
    body.textContent = '';
    if (!list.length) { body.appendChild(emptyRow(T('no_alerts'))); return; }
    list.forEach(function (a) {
      var tr = el('tr');
      var tdw = el('td', 'nowrap', fmtTime(a.created_at)); tdw.dataset.label = 'Waktu'; tr.appendChild(tdw);
      var tds = el('td', '', LBL(a.sensor)); tds.dataset.label = 'Sensor'; tr.appendChild(tds);
      var sev = el('td'); sev.dataset.label = 'Tingkat'; var sb = el('span', 'badge sev-' + a.severity, Kandang_AyamI18n.sev(a.severity));
      sev.appendChild(sb); tr.appendChild(sev);
      var tdm = el('td', 'msg', a.message || ''); tdm.dataset.label = 'Pesan'; tr.appendChild(tdm);
      var st = el('td'); st.dataset.label = 'Status'; st.appendChild(el('span', 'pill pill-' + a.status, a.status === 'open' ? T('pill_open') : T('pill_resolved')));
      tr.appendChild(st);
      var tdr = el('td', 'nowrap', a.resolved_at ? fmtTime(a.resolved_at) : '-'); tdr.dataset.label = 'Selesai'; tr.appendChild(tdr);
      body.appendChild(tr);
    });
  }
  function loadAlerts() {
    window.Kandang_AyamAPI.getAlerts(state.alertFilter, 50)
      .then(function (r) { renderAlerts(r.alerts || []); })
      .catch(function (e) {
        var body = $('alert-body');
        body.textContent = '';
        body.appendChild(emptyRow(T('alert_fail') + ((e && e.message) || T('unknown_err'))));
      });
  }

  /* ---------- start ---------- */
  function boot() {
    var mt = $('mock-tag'); if (CFG.MOCK && mt) mt.hidden = false;
    buildCards();
    buildControls();

    if (window.Kandang_Ayam3D) safe(function () { Kandang_Ayam3D.init($('scene')); });
    if (window.Kandang_AyamCallouts) safe(function () { Kandang_AyamCallouts.init($('overlay')); });
    if (window.Kandang_AyamCharts) safe(function () { Kandang_AyamCharts.init($('history-chart')); });

    document.addEventListener('Kandang_Ayam:data', function (e) { safe(function () { onData(e.detail); }); });
    document.addEventListener('Kandang_Ayam:error', function (e) { safe(function () { onError(e.detail); }); });
    document.addEventListener('Kandang_Ayam:select', function (e) {
      var d = e.detail;
      selectSensor(typeof d === 'string' ? d : (d && (d.sensor || d.key)), true);
    });

    var wrap = $('scene-wrap');
    if (window.ResizeObserver) {
      new ResizeObserver(function () { if (window.Kandang_Ayam3D) safe(function () { Kandang_Ayam3D.resize(); }); }).observe(wrap);
    } else {
      window.addEventListener('resize', function () { if (window.Kandang_Ayam3D) safe(function () { Kandang_Ayam3D.resize(); }); });
    }

    document.addEventListener('Kandang_Ayam:lang', function () {
      ORDER.forEach(function (k) { if (cards[k]) { cards[k].name.textContent = LBL(k); cards[k].root.setAttribute('aria-label', T('view_chart') + LBL(k)); } });
      Array.prototype.forEach.call($('sensor-select').options, function (o) { o.textContent = LBL(o.dataset.key); });
      if (lastPayload) safe(function () { onData(lastPayload); });
      loadAlerts(); selectSensor(state.sensor, false);
    });
    selectSensor(state.sensor, false);
    loadAlerts();
    setInterval(loadAlerts, ALERT_REFRESH_MS);
    window.Kandang_AyamAPI.startPolling();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();