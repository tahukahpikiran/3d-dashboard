# Tahukah Pikiran — 3D Employee Dashboard

MVP dashboard kantor 3D untuk monitoring dan evaluasi channel Tahukah Pikiran, dibangun dengan React, Vite, dan Three.js.
Setiap employee mewakili satu peran kerja. Tujuh ruangan divisi berjajar dalam
satu baris dan menghadap ke depan. Employee berjalan di koridor dan
beraktivitas di meja, papan divisi, rak arsip, meja rapat, atau pantry.
Klik employee untuk membuka modal tugas.

## Employee

- Rara — Ruang Riset & Naskah
- Nino — Studio Animasi
- Qila — Ruang QC
- Saka — Ruang Distribusi
- Mona — Ruang Monitoring
- Arka — Ruang Evaluasi
- Laras — Studio Long-Form

## Stack

- React untuk komponen dan state UI
- Vite untuk development server dan build
- Three.js untuk kantor 3D
- localStorage untuk data MVP lokal

## Menjalankan lokal

Prasyarat: Node.js dan npm.

```bash
npm install
npm run dev
```

Buka URL yang ditampilkan Vite, biasanya `http://localhost:5173`.

Build produksi:

```bash
npm run build
npm run preview
```

## Fitur MVP

- Kantor 3D full-screen dengan Three.js: tujuh ruangan divisi dalam satu
  baris menghadap ke depan, koridor, meja rapat, lounge, pantry, employee yang
  berjalan dan beraktivitas, serta kontrol geser, putar, zoom, dan klik.
- Modal employee berisi form tugas, tanggung jawab, dan riwayat tugas dalam
  accordion.
- Modal tugas mengelompokkan status menunggu, dikerjakan, butuh persetujuan,
  selesai, dan gagal dalam accordion.
- Tombol setujui/minta revisi untuk tugas yang menunggu persetujuan.
- Jadwal posting harian Tahukah Pikiran dalam WIB.
- Data channel API dari `public/channel-data.json` hasil sinkronisasi server.
- Catatan metrik manual untuk evaluasi performa dan pembanding.
- Data tersimpan di `localStorage` browser.
- Export dan import data sebagai JSON.
- Adapter backend modular di `src/adapters/aiAdapter.js`.
- Script sinkronisasi Buffer, YouTube, TikTok, dan Facebook di `scripts/fetch-channel-data.mjs`.

## Mode lokal dan backend

Secara default dashboard berjalan dalam mode lokal. Tugas dan metrik hanya
tersimpan di browser pengguna.

Untuk menghubungkan dashboard ke backend milikmu sendiri, salin
`.env.example` menjadi `.env`, lalu isi:

```env
VITE_API_BASE_URL=https://api.example.com
```

Saat tugas dibuat, frontend mengirim `POST /tasks` ke backend tersebut.
Backend dapat meneruskan tugas ke Kuro/orchestrator, model AI lain, Buffer,
YouTube, TikTok, Facebook, atau layanan lain.

> Jangan menaruh API key di variabel `VITE_*` atau kode frontend. Semua nilai
> frontend dapat dibaca pengunjung website. API key harus disimpan dan dipakai
> hanya di server/backend.

## Menghubungkan API semua channel

Dashboard GitHub Pages bersifat statis, jadi API key tidak boleh ditaruh di
frontend. Alur yang dipakai:

```text
Buffer / YouTube / TikTok / Facebook API
  -> GitHub Actions atau backend (kredensial sebagai secret)
  -> public/channel-data.json
  -> dashboard membaca JSON hasil sinkronisasi
```

Jalur yang dipakai: **Buffer untuk tiga channel + YouTube Data API** untuk
video upload manual Studio. Script juga mendukung TikTok/Facebook langsung
sebagai opsi nanti, tetapi tidak wajib dan tidak perlu akun developer baru.

1. **Buffer API** — satu personal API key untuk channel, antrean, draft,
   posting terkirim, error, dan metrik YouTube/TikTok/Facebook yang melewati
   Buffer. Buat key di Buffer **Settings → API → Personal Access** dengan izin
   baca akun, posting, dan insights. Simpan sebagai GitHub Secret
   `BUFFER_API_KEY`. Metrik Buffer diperbarui harian dan bisa terlambat
   sampai sekitar 24 jam.
2. **YouTube Data API** — untuk subscriber, jumlah video, dan statistik video
   publik, termasuk video utama yang diupload manual lewat YouTube Studio.
   Cara paling sederhana: aktifkan YouTube Data API v3 di Google Cloud, buat
   API key yang dibatasi ke API itu, lalu simpan sebagai `YOUTUBE_API_KEY`.
   Handle default `@tahukahpikiran`. OAuth opsional memakai
   `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, dan
   `YOUTUBE_REFRESH_TOKEN`.
3. **TikTok Display API (opsional, tidak dipakai sekarang)** — untuk follower dan metrik video publik. Perlu
   aplikasi TikTok for Developers dengan Login Kit + Display API dan scope
   `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list`.
   Simpan token hasil OAuth sebagai secret. Refresh token TikTok berotasi,
   jadi untuk jangka panjang lebih aman memakai backend dengan penyimpanan
   token; GitHub Actions cocok untuk access token yang diperbarui manual atau
   bila refresh token dikelola layanan lain.
4. **Facebook Graph API (opsional, tidak dipakai sekarang)** — untuk follower Page, Reels, dan video insights.
   Perlu Meta app dan Page access token dengan izin `pages_show_list`,
   `pages_read_engagement`, `read_insights`, dan
   `pages_manage_engagement` untuk video insights. Simpan
   `FACEBOOK_PAGE_ID` dan `FACEBOOK_PAGE_ACCESS_TOKEN` sebagai secret.

Untuk menjalankan sinkronisasi terjadwal di GitHub:

1. Buka repository → **Settings → Secrets and variables → Actions**.
2. Tambahkan secret yang tersedia. Mulai dari `BUFFER_API_KEY` dan
   `YOUTUBE_API_KEY` sudah cukup untuk antrean Buffer + data YouTube langsung.
3. Salin `docs/channel-data-workflow.yml` menjadi
   `.github/workflows/sync-channel-data.yml` di GitHub. File workflow harus
   ditambahkan manual bila integrasi GitHub yang dipakai tidak punya izin
   Workflows. Template berjalan setiap 4 jam: satu run memakai sekitar
   8 request Buffer, jadi sekitar 1.440 request per 30 hari, di bawah batas
   Buffer Free 3.000 request per 30 hari untuk tiga channel.
4. Jalankan workflow **Sync channel data** sekali lewat tab Actions.
5. Workflow memperbarui `public/channel-data.json`, commit dengan pesan
   `chore(data): sync channel metrics`, lalu workflow Pages menerbitkan ulang
   dashboard.

Uji lokal tanpa menulis file:

```bash
BUFFER_API_KEY=... npm run sync:channels -- --dry-run
```

Jangan commit `.env`, API key, access token, atau refresh token.

## Struktur proyek

```text
src/
  adapters/
    aiAdapter.js       # Kontrak pengiriman tugas ke backend
  data/
    employees.js       # Employee, jadwal, dan daftar integrasi
  components/          # Panel React dashboard
  three/
    officeScene.js     # Ruangan divisi, karakter, dan animasi aktivitas
  App.jsx              # State dan susunan dashboard
  main.jsx             # Entry React
  store.js             # localStorage serta export JSON
  styles.css           # Tampilan dashboard
```

## Pengembangan berikutnya

1. Backend autentikasi dan database bersama.
2. Worker/orchestrator yang mengambil antrean dan memperbarui status tugas.
3. Integrasi API model AI lain melalui backend.
4. Backend token untuk refresh OAuth TikTok/Facebook jangka panjang.
5. Notifikasi ketika tugas selesai, gagal, atau membutuhkan persetujuan.
6. Riwayat hasil, lampiran video, dan tautan posting pada setiap tugas.

## Catatan keamanan

- Token/jatah Muse tidak dipasang ke website ini.
- Integrasi eksternal yang belum terhubung ditandai apa adanya di dashboard.
- Jangan commit file `.env` atau API key ke GitHub.

## Design quality

Redesign dashboard memakai Taste Skill, Anti-Slop, Impeccable, Hallmark, dan
skill penulisan anti-slop yang terpasang. Arah visual, aturan anti-slop, dan
konteks produk dicatat di `DESIGN.md` dan `PRODUCT.md`.

## Live preview dengan GitHub Pages

Workflow `.github/workflows/deploy-pages.yml` membangun dashboard setiap ada
push ke branch `main`, lalu menerbitkannya ke GitHub Pages. Aktifkan sekali di
repository melalui **Settings → Pages → Build and deployment → Source:
GitHub Actions**.
