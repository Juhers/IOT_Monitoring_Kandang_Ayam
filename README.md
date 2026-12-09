# Kandang Ayam Pintar (Smart Kandang Ayam / Close House)

Dashboard monitoring kandang ayam: 3D, kartu sensor, grafik riwayat, dan riwayat alert.

**Versi GitHub Pages = demo statis.** Tidak ada PHP dan tidak ada database. Data sensor
dibangkitkan secara acak di browser (mode `MOCK` di `assets/js/api.js`), jadi aman di-host gratis.

## Cara deploy
1. Buat repo baru di GitHub, lalu upload seluruh isi folder ini (`index.html` harus berada di root repo).
2. Buka **Settings → Pages**.
3. Pilih salah satu:
   - **Deploy from a branch** → branch `main`, folder `/ (root)`, atau
   - **Source: GitHub Actions** (workflow `.github/workflows/pages.yml` sudah disediakan).
4. Tunggu beberapa menit. Alamatnya: `https://USERNAME.github.io/NAMA-REPO/`

## Catatan
- Badge **Data contoh** di bagian atas menandakan data simulasi.
- ESP32 **tidak bisa** mengirim data ke GitHub Pages (hanya hosting file statis). Firmware di
  `firmware/` tetap bisa dipakai dengan backend PHP+MySQL (XAMPP) di komputer lokal.
- Untuk data sungguhan tanpa server sendiri, perlu layanan pihak ketiga (mis. Firebase/Supabase).
