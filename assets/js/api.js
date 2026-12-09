// Klien API Smart Kandang Ayam (fetch + timeout 5 detik + mode MOCK)
(function () {
  'use strict';
  var C = window.Kandang_Ayam_CONFIG || {};
  var TIMEOUT_MS = 5000;
  var UNITS = { temperature: '°C', humidity: '%', ammonia: 'ppm', water: '%', feed: '%', disinfectant: '%', fan: '%' };
  var LABELS = { temperature: 'Suhu', humidity: 'Kelembapan', ammonia: 'Amonia', water: 'Air Minum', feed: 'Pakan', disinfectant: 'Disinfektan', fan: 'Exhaust Fan' };

  /* ---------- fetch dengan timeout & error rapi ---------- */
  function fetchJson(url) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS);
    return fetch(url, { signal: ctrl.signal, headers: { 'Accept': 'application/json' }, cache: 'no-store' })
      .then(function (res) {
        return res.text().then(function (txt) {
          var data;
          try { data = JSON.parse(txt); } catch (e) { throw new Error('Respons server bukan JSON yang valid (HTTP ' + res.status + ')'); }
          if (!res.ok || !data || data.ok === false) throw new Error((data && data.error) || ('HTTP ' + res.status));
          return data;
        });
      })
      .catch(function (err) {
        if (err && err.name === 'AbortError') throw new Error('Server tidak merespons (batas waktu 5 detik)');
        if (err instanceof TypeError) throw new Error('Tidak dapat terhubung ke server');
        throw err;
      })
      .finally(function () { clearTimeout(timer); });
  }

  function qs(obj) {
    var p = [];
    Object.keys(obj).forEach(function (k) {
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') p.push(encodeURIComponent(k) + '=' + encodeURIComponent(obj[k]));
    });
    return p.length ? '?' + p.join('&') : '';
  }

  /* ---------- MOCK ---------- */
  var TH = {
    temperature: { warn_min: 22, warn_max: 32, crit_min: 18, crit_max: 35, enabled: 1 },
    humidity: { warn_min: 50, warn_max: 75, crit_min: 40, crit_max: 85, enabled: 1 },
    ammonia: { warn_min: null, warn_max: 20, crit_min: null, crit_max: 35, enabled: 1 },
    water: { warn_min: 25, warn_max: null, crit_min: 10, crit_max: null, enabled: 1 },
    feed: { warn_min: 25, warn_max: null, crit_min: 10, crit_max: null, enabled: 1 },
    disinfectant: { warn_min: 25, warn_max: null, crit_min: 10, crit_max: null, enabled: 1 },
    fan: { warn_min: null, warn_max: null, crit_min: null, crit_max: null, enabled: 1 }
  };
  // [nilai awal, min, max, langkah]
  var WALK = { temperature: [29.5, 20, 37, 0.4], humidity: [68, 38, 88, 1.2], ammonia: [14, 2, 40, 1.5],
               water: [80, 5, 100, 0.3], feed: [55, 5, 100, 0.3], disinfectant: [28, 5, 100, 0.3], fan: [75, 0, 100, 3] };
  var cur = {};
  Object.keys(WALK).forEach(function (k) { cur[k] = WALK[k][0]; });

  function step(k) {
    var w = WALK[k];
    cur[k] = Math.max(w[1], Math.min(w[2], cur[k] + (Math.random() - 0.5) * 2 * w[3]));
    return cur[k];
  }
  function r1(x) { return Math.round(x * 10) / 10; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  // Waktu WITA (UTC+8) tanpa bergantung zona waktu browser
  function wita(ms) { return new Date(ms + 8 * 3600e3).toISOString().slice(0, 19); }

  function mockStatus(k, v) {
    var t = TH[k];
    if (v === null || v === undefined) return 'unknown';
    if ((t.crit_min !== null && v < t.crit_min) || (t.crit_max !== null && v > t.crit_max)) return 'critical';
    if ((t.warn_min !== null && v < t.warn_min) || (t.warn_max !== null && v > t.warn_max)) return 'warning';
    return 'normal';
  }

  function mockLatest() {
    var now = Date.now(), s = {}, open = 0;
    ['temperature', 'humidity', 'ammonia', 'water', 'feed', 'disinfectant'].forEach(function (k) {
      var v = r1(step(k));
      s[k] = { label: LABELS[k], value: v, unit: UNITS[k], status: mockStatus(k, v) };
      if (s[k].status !== 'normal') open++;
    });
    // jarak = kebalikan dari rumus level% pada kontrak (empty/full dari TANK_CALIBRATION)
    var cal = { water: [30, 5], feed: [40, 6], disinfectant: [25, 5] };
    Object.keys(cal).forEach(function (k) { s[k].distance_cm = r1(cal[k][0] - (s[k].value / 100) * (cal[k][0] - cal[k][1])); });
    var f = Math.round(step('fan'));
    s.fan = { label: LABELS.fan, value: f, unit: '%', rpm: f > 0 ? Math.round(f * 16) : 0, state: f > 0 ? 'running' : 'off', status: 'normal' };
    return { ok: true, server_time: wita(now).replace('T', ' '),
             device: { id: C.DEVICE_ID || 'kandang-01', last_seen: wita(now - 2000).replace('T', ' '), online: true },
             sensors: s, open_alerts: open };
  }

  var SPAN = { '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800 };
  function mockHistory(sensor, range) {
    var span = SPAN[range] || 3600, n = 120, now = Date.now(), w = WALK[sensor] || WALK.temperature;
    var mid = (w[1] + w[2]) / 2, base = w[0], amp = (w[2] - w[1]) * 0.08, pts = [];
    for (var i = 0; i < n; i++) {
      var ms = now - (n - 1 - i) * (span * 1000 / n);
      var v = base + amp * Math.sin(i / 9) + (Math.random() - 0.5) * amp * 0.6 + (mid - base) * 0.05;
      v = Math.max(w[1], Math.min(w[2], v));
      pts.push({ t: wita(ms), v: r1(v) });
    }
    return { ok: true, sensor: sensor, unit: UNITS[sensor] || '', range: range, points: pts };
  }

  function mockAlerts(status, limit) {
    var now = Date.now();
    var all = [
      { id: 5, sensor: 'disinfectant', severity: 'warning', value: 22.4, message: 'Disinfektan 22.4 % di bawah batas peringatan 25 %', status: 'open', created_at: wita(now - 1800e3).replace('T', ' '), resolved_at: null },
      { id: 4, sensor: 'ammonia', severity: 'critical', value: 38.2, message: 'Amonia 38.2 ppm melebihi batas kritis 35 ppm', status: 'resolved', created_at: wita(now - 5 * 3600e3).replace('T', ' '), resolved_at: wita(now - 4 * 3600e3).replace('T', ' ') },
      { id: 3, sensor: 'temperature', severity: 'warning', value: 33.1, message: 'Suhu 33.1 °C melebihi batas peringatan 32 °C', status: 'resolved', created_at: wita(now - 26 * 3600e3).replace('T', ' '), resolved_at: wita(now - 25 * 3600e3).replace('T', ' ') },
      { id: 2, sensor: 'fan', severity: 'critical', value: 75, message: 'Exhaust fan gangguan: RPM terlalu rendah', status: 'resolved', created_at: wita(now - 50 * 3600e3).replace('T', ' '), resolved_at: wita(now - 49 * 3600e3).replace('T', ' ') },
      { id: 1, sensor: 'feed', severity: 'warning', value: 23.0, message: 'Pakan 23 % di bawah batas peringatan 25 %', status: 'resolved', created_at: wita(now - 80 * 3600e3).replace('T', ' '), resolved_at: wita(now - 79 * 3600e3).replace('T', ' ') }
    ];
    var out = all.filter(function (a) { return !status || status === 'all' || a.status === status; });
    return { ok: true, alerts: out.slice(0, limit || 50) };
  }

  function mock(v) { return new Promise(function (res) { setTimeout(function () { res(v()); }, 80); }); }

  /* ---------- API publik ---------- */
  function getLatest() {
    if (C.MOCK) return mock(mockLatest);
    return fetchJson((C.API_BASE || 'api/') + 'latest.php' + qs({ device_id: C.DEVICE_ID }));
  }
  function getHistory(sensor, range) {
    if (C.MOCK) return mock(function () { return mockHistory(sensor, range); });
    return fetchJson((C.API_BASE || 'api/') + 'history.php' + qs({ sensor: sensor, range: range, device_id: C.DEVICE_ID }));
  }
  function getAlerts(status, limit) {
    if (C.MOCK) return mock(function () { return mockAlerts(status, limit); });
    return fetchJson((C.API_BASE || 'api/') + 'alerts.php' + qs({ status: status || 'all', limit: limit || 50 }));
  }
  function getThresholds() {
    if (C.MOCK) return mock(function () { return { ok: true, thresholds: TH }; });
    return fetchJson((C.API_BASE || 'api/') + 'thresholds.php');
  }

  var timer = null, busy = false;
  function tick() {
    if (busy) return; // jangan menumpuk request bila server lambat
    busy = true;
    getLatest()
      .then(function (p) { document.dispatchEvent(new CustomEvent('Kandang_Ayam:data', { detail: p })); })
      .catch(function (e) { document.dispatchEvent(new CustomEvent('Kandang_Ayam:error', { detail: { message: (e && e.message) || 'Kesalahan tidak diketahui' } })); })
      .finally(function () { busy = false; });
  }
  function startPolling() {
    if (timer) return;
    tick();
    timer = setInterval(tick, C.POLL_MS || 3000);
  }

  window.Kandang_AyamAPI = { getLatest: getLatest, getHistory: getHistory, getAlerts: getAlerts, getThresholds: getThresholds, startPolling: startPolling };
})();