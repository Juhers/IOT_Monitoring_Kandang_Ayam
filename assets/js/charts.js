// Grafik riwayat sensor (Chart.js 4.4.1)
(function () {
  'use strict';
  var COLORS = { temperature: '#e8590c', humidity: '#1c7ed6', ammonia: '#9c36b5', water: '#1098ad', feed: '#b8860b', disinfectant: '#2f9e44', fan: '#6f86b8' };
  var NAMES = { temperature: 'Suhu', humidity: 'Kelembapan', ammonia: 'Amonia', water: 'Air Minum', feed: 'Pakan', disinfectant: 'Disinfektan', fan: 'Kecepatan Kipas' };
  var PERCENT = { water: 1, feed: 1, disinfectant: 1, fan: 1 };
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var REFRESH_MS = 30000;

  var chart = null, canvas = null, msgEl = null, timer = null, token = 0, thCache = null, fullTimes = [], unitNow = '';
  var state = { sensor: null, range: '1h' };

  function css(name, fb) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fb;
  }
  function hexA(hex, a) {
    var h = hex.replace('#', '');
    return 'rgba(' + parseInt(h.substr(0, 2), 16) + ',' + parseInt(h.substr(2, 2), 16) + ',' + parseInt(h.substr(4, 2), 16) + ',' + a + ')';
  }
  // t = "2026-12-09T09:00:00" sudah WITA dari server -> format manual (tanpa konversi zona browser)
  function parts(t) { return /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):?(\d{2})?/.exec(t || ''); }
  function fmtLabel(t, range) {
    var m = parts(t); if (!m) return t;
    return range === '7d' ? m[3] + ' ' + MONTHS[+m[2] - 1] + ' ' + m[4] + ':' + m[5] : m[4] + ':' + m[5];
  }
  function fmtFull(t) {
    var m = parts(t); if (!m) return t;
    return m[3] + ' ' + MONTHS[+m[2] - 1] + ' ' + m[1] + ' ' + m[4] + ':' + m[5] + ':' + (m[6] || '00') + ' WITA';
  }

  function msg(text) {
    if (!msgEl) return;
    msgEl.textContent = text || '';
    msgEl.hidden = !text;
  }

  function thresholdSets(sensor, n) {
    var t = thCache && thCache[sensor];
    if (!t || Number(t.enabled) === 0) return [];
    var defs = [['warn_min', 'Batas peringatan', '#f59e0b'], ['warn_max', 'Batas peringatan', '#f59e0b'],
                ['crit_min', 'Batas kritis', '#ef4444'], ['crit_max', 'Batas kritis', '#ef4444']];
    var out = [];
    defs.forEach(function (d) {
      if (t[d[0]] === null || t[d[0]] === undefined) return;
      var val = Number(t[d[0]]), arr = [];
      for (var i = 0; i < n; i++) arr.push(val);
      out.push({ label: d[1], data: arr, borderColor: d[2], borderWidth: 1.4, borderDash: [6, 4], pointRadius: 0, pointHoverRadius: 0, fill: false, tension: 0 });
    });
    return out;
  }

  function ensureChart() {
    if (chart || !window.Chart) return;
    chart = new Chart(canvas.getContext('2d'), {
      type: 'line',
      data: { labels: [], datasets: [] },
      options: {
        responsive: true, maintainAspectRatio: false,
        animation: { duration: 300 },
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 8, maxRotation: 0 } },
          y: { title: { display: true, text: '' } }
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { boxWidth: 22, filter: function (item, data) { return data.datasets.findIndex(function (d) { return d.label === item.text; }) === item.datasetIndex; } }
          },
          tooltip: {
            filter: function (item) { return item.datasetIndex === 0; },
            callbacks: {
              title: function (items) { return fmtFull(fullTimes[items[0].dataIndex]); },
              label: function (c) { return ' ' + (c.parsed.y === null ? '-' : Number(c.parsed.y).toFixed(1)) + ' ' + unitNow; }
            }
          }
        }
      }
    });
  }

  function theme() {
    var muted = css('--muted', '#5b6876'), line = css('--line', '#d8dee5');
    Chart.defaults.color = muted;
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    chart.options.scales.x.ticks.color = muted;
    chart.options.scales.y.ticks.color = muted;
    chart.options.scales.y.grid = { color: line };
    chart.options.scales.y.title.color = muted;
    chart.options.plugins.legend.labels.color = muted;
  }

  function render(res, sensor, range) {
    var pts = res.points || [];
    var color = COLORS[sensor] || '#1f6f78';
    unitNow = res.unit || '';
    fullTimes = pts.map(function (p) { return p.t; });
    msg(pts.length ? '' : 'Belum ada data untuk rentang ini.');
    theme();
    chart.data.labels = pts.map(function (p) { return fmtLabel(p.t, range); });
    chart.data.datasets = [{
      label: (window.Kandang_AyamI18n ? Kandang_AyamI18n.sensor(sensor) : (NAMES[sensor] || sensor)) + (unitNow ? ' (' + unitNow + ')' : ''),
      data: pts.map(function (p) { return p.v; }),
      borderColor: color, backgroundColor: hexA(color, 0.12), fill: true,
      tension: 0.35, pointRadius: 0, pointHoverRadius: 4, borderWidth: 2, spanGaps: true
    }].concat(thresholdSets(sensor, pts.length));
    chart.options.scales.y.title.text = unitNow;
    chart.options.scales.y.min = PERCENT[sensor] ? 0 : undefined;
    chart.options.scales.y.max = PERCENT[sensor] ? 100 : undefined;
    chart.update();
  }

  function load() {
    if (!canvas || !state.sensor || !window.Chart) return Promise.resolve();
    var my = ++token, sensor = state.sensor, range = state.range;
    var api = window.Kandang_AyamAPI;
    return Promise.all([
      api.getHistory(sensor, range),
      api.getThresholds().then(function (r) { thCache = r.thresholds || thCache; }).catch(function () { /* batas opsional */ })
    ]).then(function (r) {
      if (my !== token) return; // sudah ada permintaan yang lebih baru
      ensureChart();
      render(r[0], sensor, range);
    }).catch(function (e) {
      if (my !== token) return;
      msg((window.Kandang_AyamI18n ? Kandang_AyamI18n.t('chart_fail') : 'Gagal memuat grafik: ') + ((e && e.message) || ''));
    });
  }

  function init(canvasEl) {
    canvas = canvasEl;
    msgEl = document.createElement('div');
    msgEl.className = 'chart-msg';
    msgEl.hidden = true;
    canvas.parentElement.appendChild(msgEl);
    if (!window.Chart) { msg('Library Chart.js tidak termuat.'); return; }
    ensureChart();
    if (timer) clearInterval(timer);
    timer = setInterval(function () { if (!document.hidden) load(); }, REFRESH_MS);
    document.addEventListener('Kandang_Ayam:theme', function () { setTimeout(function () { if (chart && chart.data.datasets.length) { theme(); chart.update('none'); } }, 30); });
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var onChange = function () { if (chart && chart.data.datasets.length) { theme(); chart.update('none'); } };
      if (mq.addEventListener) mq.addEventListener('change', onChange);
    }
  }

  function show(sensorKey, range) {
    state.sensor = sensorKey;
    state.range = range || state.range;
    return load();
  }

  window.Kandang_AyamCharts = { init: init, show: show };
})();