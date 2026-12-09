// Konfigurasi frontend Smart Kandang Ayam (versi statis untuk GitHub Pages)
window.Kandang_Ayam_CONFIG = {
  API_BASE: 'api/',          // hanya dipakai jika MOCK=false dan ada backend
  DEVICE_ID: 'kandang-01',
  POLL_MS: 3000,
  OFFLINE_AFTER_SEC: 60,
  CAMPUS_NAME: 'Politeknik Negeri Ujung Pandang',
  CAMPUS_LOGO: 'assets/img/logo-pnup.png',
  // Versi GitHub Pages: tanpa database & tanpa PHP, data dibangkitkan di browser (simulasi).
  // Tambahkan ?mock=0 pada URL untuk mematikan simulasi (butuh backend di API_BASE).
  MOCK: !/[?&]mock=0(&|$)/.test(location.search)
};
