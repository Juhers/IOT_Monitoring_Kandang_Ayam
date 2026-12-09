# 🐔 Kandang Ayam Pintar (Smart Kandang Ayam / Close House)

Sistem monitoring dan kontrol kandang ayam tertutup (*close house*) berbasis **ESP32**.
Sensor membaca suhu, kelembapan, amonia, dan level tangki; data dikirim ke server lalu
ditampilkan pada dashboard web dengan **visual 3D**, grafik riwayat, dan **notifikasi Telegram**.

Proyek ini dikembangkan di **Politeknik Negeri Ujung Pandang**, Makassar.

> 🔗 **Demo online:** `https://USERNAME.github.io/NAMA-REPO/`
> (demo statis dengan data simulasi, lihat bagian [Dua versi](#dua-versi-di-repositori-ini))

---

## Fitur

- **Monitoring real-time**: suhu, kelembapan, amonia (ppm), level air minum, pakan, dan disinfektan, plus status kipas.
- **Dashboard 3D** kandang (Three.js) dengan *callout* nilai sensor.
- **Grafik riwayat** per sensor (1 jam, 6 jam, 24 jam, 7 hari) dengan Chart.js.
- **Sistem alert**: ambang batas *warning* dan *critical* per sensor, riwayat alert, dan notifikasi **Telegram**.
- **Deteksi offline**: perangkat dianggap offline bila tidak mengirim data lebih dari 60 detik.
- **Kipas otomatis** berdasarkan suhu (4 level, ada histeresis) dan deteksi kipas macet (*fault*) dari RPM.
- **Mode simulasi di firmware** untuk menguji alur ESP32 → API → database tanpa sensor.
- Tema terang/gelap, bahasa Indonesia/Inggris, layar penuh.

## Dua versi di repositori ini

| Versi | Isi | Butuh backend? | Data |
|---|---|---|---|
| **Demo statis** (folder ini, di-host lewat GitHub Pages) | `index.html` + `assets/` | Tidak | Simulasi acak di browser (badge **Data contoh**) |
| **Sistem lengkap** (file ZIP di repositori ini) | Dashboard + API PHP + MySQL + Telegram + firmware | Ya (PHP + MySQL, mis. XAMPP) | Data sungguhan dari ESP32 |

GitHub Pages hanya menyajikan file statis, jadi ESP32 **tidak bisa** mengirim data ke sana.
Untuk data sungguhan, gunakan **sistem lengkap** di bawah.

---

## Arsitektur

```
ESP32 ──HTTP POST (JSON + X-API-KEY)──► api/ingest.php ──► MySQL
 │                                          │                │
 ├ DHT22 (suhu, kelembapan)                 └► alert_engine ─► Telegram
 ├ MQ-135 (amonia)                                            │
 ├ 3× HC-SR04 (air, pakan, disinfektan)     Dashboard (browser) ◄── api/latest.php
 └ AC dimmer + tachometer (kipas)                                 history.php, alerts.php, thresholds.php
```

## Perangkat keras

| Komponen | Fungsi | Pin ESP32 |
|---|---|---|
| DHT22 | Suhu & kelembapan | GPIO4 (+ pull-up 10k) |
| MQ-135 | Amonia (NH₃) | GPIO34 (ADC1) |
| HC-SR04 #1 | Level air minum | TRIG 25, ECHO 32 |
| HC-SR04 #2 | Level pakan | TRIG 26, ECHO 33 |
| HC-SR04 #3 | Level disinfektan | TRIG 27, ECHO 35 |
| AC dimmer (optocoupler) | Kecepatan kipas | ZC 18, GATE 19 |
| Tachometer (opsional) | RPM kipas | GPIO23 |

> ⚠️ **Level tegangan:** keluaran 5 V (AOUT MQ-135 dan ECHO HC-SR04) **wajib** melewati
> *voltage divider* (10k + 20k) karena ESP32 hanya toleran 3,3 V.
>
> ⚠️ **Keselamatan listrik AC 220 V:** gunakan hanya modul dimmer ber-isolasi optocoupler,
> pasang di dalam box tertutup ber-grounding dengan MCB/fuse, dan matikan listrik sebelum
> memegang rangkaian. Pengerjaan wiring AC sebaiknya dilakukan orang yang kompeten.

## Menjalankan sistem lengkap

### 1. Persiapan server (XAMPP)

1. Ekstrak ZIP sistem lengkap, lalu salin folder `Kandang_Ayam/` ke `xampp/htdocs/`.
2. Jalankan **Apache** dan **MySQL** di XAMPP Control Panel. Pastikan ekstensi **cURL** aktif (untuk Telegram).
3. Buka phpMyAdmin, lalu **Import** `database/schema.sql`. Ini membuat database `Kandang_Ayam`
   beserta tabel `sensor_readings`, `thresholds`, `alerts`, `devices`, dan ambang batas bawaan.
4. Edit `config/config.php`:

   ```php
   define('DB_HOST', 'localhost');
   define('DB_NAME', 'Kandang_Ayam');
   define('DB_USER', 'root');
   define('DB_PASS', '');
   define('DEVICE_API_KEY', 'GANTI_DENGAN_KUNCI_ACAK_PANJANG');
   define('TELEGRAM_BOT_TOKEN', 'ISI_TOKEN');   // opsional
   define('TELEGRAM_CHAT_ID',   'ISI_CHAT_ID'); // opsional
   ```

5. Buka dashboard di `http://localhost/Kandang_Ayam/`.

### 2. Firmware ESP32

1. Install di Arduino IDE: **ESP32 core** (2.x atau 3.x), library **DHT sensor library** (Adafruit, termasuk Unified Sensor), dan **ArduinoJson**.
2. Buka `firmware/Kandang_Ayam_esp32/Kandang_Ayam_esp32.ino` dan isi:

   ```cpp
   #define WIFI_SSID   "ISI_NAMA_WIFI"
   #define WIFI_PASS   "ISI_PASSWORD_WIFI"
   #define SERVER_IP   "192.168.1.8"      // IP komputer XAMPP (cek dengan ipconfig)
   #define API_KEY     "ISI_API_KEY"      // harus sama dengan DEVICE_API_KEY di config.php
   #define DEVICE_ID   "kandang-01"
   ```

3. **Kalibrasi MQ-135** sebelum dipakai: ukur `MQ_R0_KOHM` di udara bersih. Nilai bawaan hanya contoh.
4. Upload ke ESP32, lalu buka Serial Monitor (115200 baud, newline).

### 3. Mode simulasi (tes tanpa sensor)

Set `SIM_MODE_DEFAULT true` atau ketik perintah di Serial Monitor:

| Perintah | Fungsi |
|---|---|
| `sim on` / `sim off` | Aktifkan / matikan simulasi |
| `sim` | Lihat status dan statistik OK/GAGAL |
| `send` | Kirim 1 data sekarang |

Saat simulasi, data dibuat acak lalu dikirim lewat alur POST yang sama dengan data asli.
Tiap beberapa siklus satu field sengaja dibuat `null` untuk menguji penanganan nilai kosong.
Gunakan `SIM_DEVICE_ID` berbeda (mis. `kandang-sim`) agar data uji tidak bercampur.

## API

Semua respons berformat JSON dengan field `ok`.

| Endpoint | Method | Keterangan |
|---|---|---|
| `api/ingest.php` | POST | Terima data ESP32 (header `X-API-KEY`) |
| `api/latest.php` | GET | Data terbaru + status per sensor (`?device_id=`) |
| `api/history.php` | GET | Riwayat (`?sensor=`, `?range=1h\|6h\|24h\|7d`) |
| `api/alerts.php` | GET | Daftar alert (`?status=open\|resolved\|all`, `?limit=`) |
| `api/thresholds.php` | GET / POST | Lihat / ubah ambang batas |

Contoh payload `ingest.php`:

```json
{
  "device_id": "kandang-01",
  "temperature": 29.8, "humidity": 68.5,
  "ammonia_ppm": 14.2, "ammonia_raw": 1180,
  "water_distance_cm": 12.4, "feed_distance_cm": 20.1, "disinfectant_distance_cm": 9.8,
  "fan_speed_pct": 75, "fan_rpm": 1200
}
```

Nilai di luar rentang wajar disimpan sebagai `NULL`. Level tangki (%) dihitung server dari jarak
sensor memakai `TANK_CALIBRATION` di `config/config.php`; sesuaikan `empty_cm` dan `full_cm`
dengan ukuran tangki kamu.

## Ambang batas bawaan

| Sensor | Warning | Critical |
|---|---|---|
| Suhu (°C) | < 22 atau > 32 | < 18 atau > 35 |
| Kelembapan (%) | < 50 atau > 75 | < 40 atau > 85 |
| Amonia (ppm) | > 20 | > 35 |
| Air / Pakan / Disinfektan (%) | < 25 | < 10 |

Ambang dapat diubah lewat tabel `thresholds`. Jeda minimal antar notifikasi untuk sensor yang
sama adalah 15 menit (`ALERT_COOLDOWN_MIN`).

## Deploy demo ke GitHub Pages

1. Pastikan `index.html` ada di root repositori.
2. **Settings → Pages**, lalu pilih *Deploy from a branch* (`main`, `/ (root)`) atau *GitHub Actions*
   (workflow `.github/workflows/pages.yml` sudah disediakan).
3. Alamat demo: `https://USERNAME.github.io/NAMA-REPO/`

Di `assets/js/config.js`, demo berjalan dengan `MOCK: true`. Tambahkan `?mock=0` pada URL untuk
mematikan simulasi (hanya berguna bila ada backend di `API_BASE`).

## Struktur proyek

```
Kandang_Ayam/
├── index.html
├── assets/            css/, js/ (api, app, charts, scene3d, callouts, prefs, config), img/
├── api/               ingest, latest, history, alerts, thresholds (PHP)
├── lib/               helpers.php, status.php, alert_engine.php, telegram.php
├── config/            config.php, db.php
├── database/          schema.sql
└── firmware/          Kandang_Ayam_esp32/Kandang_Ayam_esp32.ino
```

## Keamanan

- **Jangan** commit SSID/password WiFi, `DEVICE_API_KEY`, token Telegram, atau kredensial database ke repositori publik.
- Ganti `DEVICE_API_KEY` bawaan dengan kunci acak panjang, dan samakan di firmware.
- Pakai user MySQL khusus (bukan `root` tanpa password) bila server diakses dari luar jaringan lokal.

## Pemecahan masalah

- **HTTP 500 `Terjadi kesalahan pada server`**: ini pesan generik dari penangkap exception. Cek `xampp/apache/logs/error.log`.
  Penyebab umum: file di `lib/` tidak lengkap (`status.php` harus ada di `lib/`, bukan `api/`), MySQL belum jalan, atau skema tabel belum diimpor.
- **HTTP 401 `API key tidak valid`**: `API_KEY` di firmware berbeda dengan `DEVICE_API_KEY` di `config.php`.
- **Dashboard menampilkan "Koneksi ke server terputus"**: periksa Apache aktif dan `API_BASE` di `assets/js/config.js`.
- **Data tidak masuk dari ESP32**: pastikan ESP32 dan komputer satu jaringan, dan `SERVER_IP` benar.
- **Nilai amonia `null` di awal**: normal, MQ-135 butuh pemanasan sekitar 60 detik.

## Teknologi

ESP32 (Arduino), PHP 8, MySQL/MariaDB, HTML/CSS/JavaScript, Three.js r128, Chart.js 4, Telegram Bot API.

## Pengembang

M. Zuhayr Ramadhan, D-4 Teknik Mekatronika, Politeknik Negeri Ujung Pandang.

## Lisensi

Tambahkan lisensi sesuai kebutuhan (mis. MIT) di file `LICENSE`.
