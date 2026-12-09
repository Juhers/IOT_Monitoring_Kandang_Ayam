// Preferensi tampilan: tema terang/gelap, bahasa ID/EN, jam WITA, logo kampus, layar penuh
(function () {
  'use strict';
  var CFG = window.Kandang_Ayam_CONFIG || {};
  var D = {
    id: {
      app_title: 'Monitoring Kandang Ayam', hint3d: 'Geser untuk memutar, cubit untuk zoom',
      connecting: 'Menghubungkan', online: 'Online', offline: 'Offline', disconnected: 'Terputus', waiting: 'Menunggu data',
      updated: 'Diperbarui', mock: 'Data contoh', alerts_active: 'alert aktif', banner: 'Koneksi ke server terputus',
      sum_normal: 'Normal', sum_warning: 'Peringatan', sum_critical: 'Kritis', sum_offline: 'Offline / tidak ada data',
      chart_title: 'Grafik riwayat', pick_sensor: 'Pilih sensor', range: 'Rentang waktu',
      r1h: '1 jam', r6h: '6 jam', r24h: '24 jam', r7d: '7 hari',
      alert_title: 'Riwayat alert', filter: 'Filter alert', f_all: 'Semua', f_open: 'Aktif', f_resolved: 'Selesai',
      th_time: 'Waktu', th_sensor: 'Sensor', th_sev: 'Tingkat', th_msg: 'Pesan', th_status: 'Status', th_done: 'Selesai',
      loading_alerts: 'Memuat alert', no_alerts: 'Tidak ada alert.', alert_fail: 'Gagal memuat alert: ', unknown_err: 'kesalahan tidak diketahui',
      view_chart: 'Lihat grafik ', sensor_dist: 'Jarak sensor ', waiting_badge: 'Menunggu',
      st_normal: 'Normal', st_warning: 'Peringatan', st_critical: 'Kritis', st_unknown: 'Tidak diketahui', st_offline: 'Offline',
      fan_running: 'Berputar', fan_off: 'Mati', fan_fault: 'Gangguan', fan_unknown: 'Tidak diketahui',
      sev_warning: 'Peringatan', sev_critical: 'Kritis', pill_open: 'Aktif', pill_resolved: 'Selesai',
      s_temperature: 'Suhu', s_humidity: 'Kelembapan', s_ammonia: 'Amonia', s_water: 'Air Minum', s_feed: 'Pakan', s_disinfectant: 'Disinfektan', s_fan: 'Exhaust Fan',
      no_data: 'Tidak ada data', dist: 'jarak', chart_fail: 'Gagal memuat grafik: ',
      theme_to_dark: 'Ganti ke mode gelap', theme_to_light: 'Ganti ke mode terang', lang_to: 'Switch to English', fullscreen: 'Layar penuh',
      footer: 'Sistem pemantauan kandang ayam close house berbasis IoT', months: 'Jan,Feb,Mar,Apr,Mei,Jun,Jul,Agu,Sep,Okt,Nov,Des'
    },
    en: {
      app_title: 'Chicken Coop Monitoring', hint3d: 'Drag to rotate, pinch to zoom',
      connecting: 'Connecting', online: 'Online', offline: 'Offline', disconnected: 'Disconnected', waiting: 'Waiting for data',
      updated: 'Updated', mock: 'Sample data', alerts_active: 'active alerts', banner: 'Connection to server lost',
      sum_normal: 'Normal', sum_warning: 'Warning', sum_critical: 'Critical', sum_offline: 'Offline / no data',
      chart_title: 'History chart', pick_sensor: 'Select sensor', range: 'Time range',
      r1h: '1 hour', r6h: '6 hours', r24h: '24 hours', r7d: '7 days',
      alert_title: 'Alert history', filter: 'Alert filter', f_all: 'All', f_open: 'Active', f_resolved: 'Resolved',
      th_time: 'Time', th_sensor: 'Sensor', th_sev: 'Level', th_msg: 'Message', th_status: 'Status', th_done: 'Resolved',
      loading_alerts: 'Loading alerts', no_alerts: 'No alerts.', alert_fail: 'Failed to load alerts: ', unknown_err: 'unknown error',
      view_chart: 'Show chart for ', sensor_dist: 'Sensor distance ', waiting_badge: 'Waiting',
      st_normal: 'Normal', st_warning: 'Warning', st_critical: 'Critical', st_unknown: 'Unknown', st_offline: 'Offline',
      fan_running: 'Running', fan_off: 'Off', fan_fault: 'Fault', fan_unknown: 'Unknown',
      sev_warning: 'Warning', sev_critical: 'Critical', pill_open: 'Active', pill_resolved: 'Resolved',
      s_temperature: 'Temperature', s_humidity: 'Humidity', s_ammonia: 'Ammonia', s_water: 'Water', s_feed: 'Feed', s_disinfectant: 'Disinfectant', s_fan: 'Exhaust fan',
      no_data: 'No data', dist: 'distance', chart_fail: 'Failed to load chart: ',
      theme_to_dark: 'Switch to dark mode', theme_to_light: 'Switch to light mode', lang_to: 'Ganti ke Bahasa Indonesia', fullscreen: 'Fullscreen',
      footer: 'IoT-based close house chicken coop monitoring system', months: 'Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec'
    }
  };

  // ---------- Set ikon SVG buatan sendiri (garis 1.8px, warna mengikuti currentColor) ----------
  var ICON_PATHS = {
    temperature: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 9.5v6.5"/>',
    humidity: '<path d="M12 3s6 6.2 6 10.5A6 6 0 0 1 6 13.5C6 9.2 12 3 12 3z"/><path d="M9.2 14.2a3 3 0 0 0 2.3 2.4"/>',
    ammonia: '<circle cx="12" cy="12" r="3.9"/><circle cx="5.3" cy="5.3" r="2.6"/><circle cx="5.3" cy="18.7" r="2.6"/><circle cx="18.7" cy="18.7" r="2.6"/><path stroke-width="2.2" d="M7.14 7.14 9.24 9.24M7.14 16.86 9.24 14.76M16.86 16.86 14.76 14.76"/><path stroke-width="1.3" d="M10.6 13.6V10.4L13.4 13.6V10.4M4.4 4.1v2.4M6.2 4.1v2.4M4.4 5.3h1.8M4.4 17.5v2.4M6.2 17.5v2.4M4.4 18.7h1.8M17.8 17.5v2.4M19.6 17.5v2.4M17.8 18.7h1.8"/>',
    water: '<path d="M6 4h12l-1.6 15a2 2 0 0 1-2 1.8H9.6a2 2 0 0 1-2-1.8z"/><path d="M7.2 10.5c1.6-1 3-1 4.8 0s3.2 1 4.8 0"/>',
    feed: '<path d="M3.5 12h17l-1.8 7a1.6 1.6 0 0 1-1.5 1.2H6.8A1.6 1.6 0 0 1 5.3 19z"/><path d="M7 12c.6-3.2 2.7-5 5-5s4.4 1.8 5 5"/><path d="M10 9.6h.01M13.4 9h.01M12 11h.01M15 10.8h.01"/>',
    disinfectant: '<path d="M9 3h6M10 3v6l-5 9.2A2 2 0 0 0 6.8 21h10.4a2 2 0 0 0 1.8-2.8L14 9V3"/><path d="M7.6 15h8.8"/>',
    fan: '<circle cx="12" cy="12" r="1.5"/><ellipse cx="12" cy="6.6" rx="2.3" ry="3.9"/><ellipse cx="12" cy="6.6" rx="2.3" ry="3.9" transform="rotate(90 12 12)"/><ellipse cx="12" cy="6.6" rx="2.3" ry="3.9" transform="rotate(180 12 12)"/><ellipse cx="12" cy="6.6" rx="2.3" ry="3.9" transform="rotate(270 12 12)"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
    moon: '<path d="M20 14.6A8 8 0 0 1 9.4 4 8 8 0 1 0 20 14.6z"/>',
    expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>'
  };
  window.Kandang_AyamIcons = {
    get: function (name) {
      var p = ICON_PATHS[name]; if (!p) return '';
      return '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + p + '</svg>';
    }
  };
  function ico(n) { return window.Kandang_AyamIcons.get(n); }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  var lang = store('ka_lang') || ((navigator.language || 'id').slice(0, 2) === 'id' ? 'id' : 'en');
  if (!D[lang]) lang = 'id';
  var theme = store('ka_theme') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  function t(k) { return (D[lang] && D[lang][k]) || D.id[k] || k; }
  function months() { return t('months').split(','); }
  var I18N = {
    t: t, lang: function () { return lang; }, months: months,
    sensor: function (k) { var v = D[lang]['s_' + k]; return v || k; },
    status: function (s) { return t('st_' + s); }, fan: function (s) { return t('fan_' + s); }, sev: function (s) { return t('sev_' + s); }
  };
  window.Kandang_AyamI18n = I18N;

  function $(id) { return document.getElementById(id); }
  function applyStatic() {
    document.documentElement.lang = lang;
    document.title = t('app_title');
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (e) { e.textContent = t(e.getAttribute('data-i18n')); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-aria]'), function (e) { e.setAttribute('aria-label', t(e.getAttribute('data-i18n-aria'))); });
    Array.prototype.forEach.call(document.querySelectorAll('.kc-bubble[data-sensor]'), function (b) {
      var l = b.querySelector('.kc-label'); if (l) l.textContent = I18N.sensor(b.getAttribute('data-sensor'));
    });
    $('lang-label').textContent = lang === 'id' ? 'EN' : 'ID';
    $('btn-lang').title = t('lang_to');
    $('btn-full').title = t('fullscreen');
    applyThemeLabels();
  }
  function applyThemeLabels() {
    $('theme-ico').innerHTML = ico(theme === 'dark' ? 'sun' : 'moon');
    $('btn-theme').title = theme === 'dark' ? t('theme_to_light') : t('theme_to_dark');
    $('btn-theme').setAttribute('aria-label', $('btn-theme').title);
  }
  function setTheme(v) {
    theme = v; store('ka_theme', v);
    document.documentElement.setAttribute('data-theme', v);
    var m = document.querySelector('meta[name="color-scheme"]'); if (m) m.content = v;
    var tc = document.querySelector('meta[name="theme-color"]'); if (tc) tc.content = v === 'dark' ? '#0a1220' : '#f3f7fd';
    if ($('btn-theme')) applyThemeLabels();
    document.dispatchEvent(new CustomEvent('Kandang_Ayam:theme', { detail: { theme: v } }));
  }
  function setLang(v) {
    lang = v; store('ka_lang', v); applyStatic();
    document.dispatchEvent(new CustomEvent('Kandang_Ayam:lang', { detail: { lang: v } }));
  }
  function clock() {
    var e = $('clock'); if (!e) return;
    try {
      var p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Makassar', day: '2-digit', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
        .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
      e.textContent = p.day + ' ' + months()[+p.month - 1] + ' ' + p.year + ' ' + p.hour + ':' + p.minute + ':' + p.second + ' WITA';
    } catch (err) { e.textContent = ''; }
  }
  function initLogo() {
    var img = $('campus-logo'), fb = 'assets/img/logo-kampus.svg', tried = false;
    img.onerror = function () { if (!tried) { tried = true; img.src = fb; } };
    img.src = CFG.CAMPUS_LOGO || fb;
    $('campus-name').textContent = CFG.CAMPUS_NAME || 'Nama Kampus';
    $('foot-campus').textContent = CFG.CAMPUS_NAME || 'Nama Kampus';
  }
  function toggleFull() {
    var w = $('scene-wrap'), d = document;
    if (d.fullscreenElement) { d.exitFullscreen(); return; }
    if (w.requestFullscreen) w.requestFullscreen(); else if (w.webkitRequestFullscreen) w.webkitRequestFullscreen();
  }
  document.documentElement.setAttribute('data-theme', theme); // segera, cegah kedip
  function boot() {
    $('lang-ico').innerHTML = ico('globe'); $('btn-full').innerHTML = ico('expand');
    initLogo(); applyStatic(); setTheme(theme); clock(); setInterval(clock, 1000);
    $('btn-theme').addEventListener('click', function () { setTheme(theme === 'dark' ? 'light' : 'dark'); });
    $('btn-lang').addEventListener('click', function () { setLang(lang === 'id' ? 'en' : 'id'); });
    $('btn-full').addEventListener('click', toggleFull);
    if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) $('btn-full').hidden = true;
    document.addEventListener('fullscreenchange', function () { window.dispatchEvent(new Event('resize')); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
