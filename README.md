<p align="center">
  <a href="https://tahukahpikiran.github.io/3d-dashboard/">
    <img src="public/logo-tahukah-pikiran.svg" alt="Logo Tahukah Pikiran" width="160">
  </a>
</p>

<h3 align="center">Tahukah Pikiran — 3D Employee Dashboard</h3>

<div align="center">

[![Status](https://img.shields.io/badge/status-aktif-success.svg)](https://tahukahpikiran.github.io/3d-dashboard/)
[![GitHub Issues](https://img.shields.io/github/issues/tahukahpikiran/3d-dashboard.svg)](https://github.com/tahukahpikiran/3d-dashboard/issues)
[![GitHub Pull Requests](https://img.shields.io/github/issues-pr/tahukahpikiran/3d-dashboard.svg)](https://github.com/tahukahpikiran/3d-dashboard/pulls)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

</div>

---

Dashboard kantor 3D untuk memantau dan mengevaluasi channel **Tahukah Pikiran**
(YouTube, TikTok, dan Facebook) sekaligus menjadi pusat kerja produksinya:
tujuh employee mewakili peran riset, animasi, QC, penjadwalan, monitoring,
evaluasi, dan long-form. Perintah, persetujuan video final, jadwal kerja, dan
hasil pekerjaan mengalir lewat dashboard ini dan backend Cloudflare-nya.

**Live:** https://tahukahpikiran.github.io/3d-dashboard/

## 📝 Table of Contents

- [About](#-about)
- [Getting Started](#-getting-started)
- [Running the tests](#-running-the-tests)
- [Usage](#-usage)
- [Deployment](#-deployment)
- [Built Using](#-built-using)
- [Authors](#-authors)
- [Acknowledgements](#-acknowledgements)
- [License](#-license)

## 🧐 About

Tahukah Pikiran adalah channel Shorts/Reels/TikTok berbahasa Indonesia tentang
psikologi dan perilaku manusia, dengan model video utama + Part 2 setiap hari
dan produksi rutin per batch 5 hari. Dashboard ini menampilkan kantor 3D
full-screen berisi tujuh ruangan divisi satu baris menghadap depan; employee
berjalan dan beraktivitas di meja, papan divisi, rak arsip, meja rapat, dan
pantry. Klik employee untuk zoom-in close-up dan membuka panelnya.

Di balik kantor 3D itu, dashboard adalah alat kerja sungguhan:

- **Tugas** — modal empat tab: Batch (jendela bergeser dua periode produksi),
  Konfirmasi (preview video final dari KV Cloudflare + Setujui/Minta revisi),
  Long-form (papan produksi episode panjang dengan gerbang persetujuan gaya
  dan konfirmasi final), dan Papan tugas (termasuk persetujuan tugas
  sensitif). Pekerjaan rutin tiap employee, termasuk tahap long-form
  miliknya, tampil di tab Tugas employee penanggung jawabnya.
- **Jadwal** — jadwal posting harian WIB dan antrean API tiga channel:
  YouTube dari antrean terjadwal Studio (OAuth, hanya setelah login),
  TikTok dan Facebook dari Buffer.
- **Evaluasi** — data channel sinkronisasi 4 jam, data langsung
  YouTube/TikTok/Facebook setelah login, catatan metrik manual, dan Riwayat
  berisi log semua proses batch dan episode long-form (tahap, video/bab,
  catatan revisi, keputusan gerbang, log cek pra/pasca-tayang) tanpa ada
  yang dihapus.
- **Data** — login sesi backend, status koneksi tiap channel, dan status
  integrasi dari keadaan nyata.
- **Musik** — piano waltz ala Ghibli orisinal yang dirender offline sekali di
  browser, disimpan di IndexedDB, lalu diputar sebagai loop 40 detik.

Backend-nya berupa Cloudflare Worker + KV: sesi login 5 hari, antrean tugas,
jadwal kerja, papan produksi Shorts dan long-form, preview video final,
data channel langsung, dan
penanda perubahan (`wake-version`) yang diperiksa penjaga ringan tiap menit
agar agen hanya dibangunkan saat ada perintah, persetujuan, atau revisi baru.

| Employee | Peran | Tanggung jawab | Hasil |
| --- | --- | --- | --- |
| Rara | Riset & Naskah | Cari topik, verifikasi studi, hook + naskah utama dan Part 2 dengan CTA pilihan biner | Naskah batch 5 topik |
| Nino | Animator | Ilustrasi SVG terprogram dominan, aset pada kata yang diucapkan, transisi, caption kinetik, voice over, render final Shorts dan animasi stickman long-form | Video final |
| Qila | QC Visual & Audio | Karakter utuh, tangan/leher, gelembung satu bentuk, overlap, caption maks. ±4 baris tanpa dash jeda, tempo/jeda, fade, tanpa teaser besok | Video lolos QC atau daftar temuan |
| Saka | Scheduler | YouTube Studio 12.30/18.30, TikTok Buffer Automatic 14.00/19.30 (label AI + cover hook), Facebook Buffer 15.00/20.30 (label AI), verifikasi antrean | Antrean terjadwal terverifikasi |
| Mona | Monitor Tayang | Cek pra-tayang 11.00 dan pasca-tayang 21.00 WIB, enam posting terbit, tidak duplikat, tidak terlambat, label AI | Laporan status tayang di dashboard |
| Arka | Analis Evaluasi | Performa YouTube/TikTok/Facebook, utama vs Part 2, rekomendasi topik dan CTA batch berikut | Laporan evaluasi dan rekomendasi |
| Laras | Producer Long-Form | Produser episode 5–7 menit (bukan merangkap semua): struktur bab/hook/storyboard, kebutuhan SFX dan background sound, koordinasi Rara, Nino, Qila, Saka, Mona, dan Arka | Rencana dan hasil akhir episode panjang |

Alur produksinya: Rara → Nino → Qila → **Kamu (Konfirmasi)** → Saka → Mona →
Arka. Tahap Konfirmasi milik pemilik channel: video final yang lolos QC
ditonton, lalu disetujui atau diminta revisi, dan tidak ada yang dijadwalkan
sebelum disetujui. Kuro mengorkestrasi di belakang layar dan membagi eksekusi
ke pekerja yang sesuai, jadi pemilik cukup memberi perintah ke pekerja
terkait — untuk episode panjang utuh, cukup ke Laras. Episode long-form full
menunggu persetujuan gaya stickman sebelum dirender. Rincian tiap pekerja juga
tampil di tab **Tanggung jawab** pada panel employee di dashboard.

Arsitektur datanya:

```text
Buffer API + YouTube Data API
  -> GitHub Actions tiap 4 jam (kredensial sebagai secret)
  -> public/channel-data.json (publik)
  -> dashboard membaca JSON hasil sinkronisasi

YouTube / TikTok / Facebook langsung + antrean YouTube Studio
  -> Cloudflare Worker (secret + token di KV privat)
  -> hanya sesi login dashboard

Tugas, jadwal kerja, papan produksi Shorts/long-form, preview final
  -> Cloudflare Worker + KV
  -> aksi pemilik menaikkan wake-version
  -> penjaga ringan membangunkan agen, hasil kembali ke dashboard
```

## 🏁 Getting Started

Instruksi berikut menjalankan dashboard di mesin lokal untuk pengembangan.
Untuk memasang versi live, lihat [Deployment](#-deployment).

### Prerequisites

- Node.js 22 dan npm.
- Browser modern dengan WebGL untuk kantor 3D.

```bash
node --version   # v22.x
npm --version
```

### Installing

Clone repository, lalu pasang dependensi:

```bash
git clone https://github.com/tahukahpikiran/3d-dashboard.git
cd 3d-dashboard
npm install
```

Jalankan development server:

```bash
npm run dev
```

Buka URL yang ditampilkan Vite, biasanya `http://localhost:5173`.

Konfigurasi frontend opsional ada di `.env.example`. Salin menjadi `.env`
bila perlu mengarahkan dashboard ke backend atau file data lain:

```bash
cp .env.example .env
```

```env
VITE_API_BASE_URL=        # URL backend; kosong = mode lokal
VITE_CHANNEL_DATA_URL=    # URL JSON sinkronisasi channel; kosong = channel-data.json bawaan
VITE_TIKTOK_CLIENT_KEY=   # pengenal publik app TikTok; bukan secret
```

> Jangan menaruh API key, token, atau secret apa pun di variabel `VITE_*`
> atau kode frontend. Semua nilai frontend dapat dibaca pengunjung website.
> Kredensial hanya tinggal di backend dan GitHub Secrets.

Build produksi dan pratinjaunya:

```bash
npm run build
npm run preview
```

## 🔧 Running the tests

Tidak ada `npm test`; pengujian yang ada berupa script Node untuk logika
murni dan build produksi:

```bash
node scripts/test-batch-selection.mjs    # jendela bergeser dua batch + saringan jadwal cek
node scripts/test-integration-status.mjs # status integrasi dari data langsung/sinkronisasi
npm run build                            # memastikan bundle produksi terbangun
```

Sinkronisasi data channel bisa diuji tanpa menulis file:

```bash
BUFFER_API_KEY=... npm run sync:channels -- --dry-run
```

## 🎈 Usage

Buka dashboard live, lalu:

1. **Lihat kantornya** — geser untuk memutar kamera, zoom, atau pakai toolbar
   kamera (fit dari atas adalah tampilan default, cinematic berkeliling
   ruangan, full screen, dan tombol musik). Di HP, menu menjadi hamburger
   dan toolbar kamera horizontal di atas dock employee.
2. **Login** di menu Data → Koneksi untuk membuka fitur kerja: memberi tugas,
   data channel langsung, antrean YouTube Studio, pekerjaan rutin employee,
   ringkasan batch, riwayat proses, dan preview video final. Tanpa login,
   yang tampil hanya kantor 3D dan data sinkronisasi publik.
3. **Beri tugas** — klik employee, isi judul dan instruksi, kirim. Tombol
   menampilkan keadaan “Mengirim…” dan terkunci dari klik dobel; notifikasi
   status muncul sesudahnya. Tugas sensitif (posting, menghapus, mengirim ke
   pihak lain, mengubah pengaturan, biaya) berhenti di Papan tugas menunggu
   persetujuan pemilik.
4. **Pantau produksi** — menu Tugas tab Batch menampilkan periode berjalan
   dan berikutnya; tab Konfirmasi berisi preview video final untuk ditonton
   lalu disetujui atau diminta revisi per video. Tab Long-form menampilkan
   episode panjang per tahap dan bab, dengan gerbang Persetujuan gaya dan
   Konfirmasi final yang diputuskan pemilik dari lampiran preview-nya.
   Penjadwalan hanya berjalan setelah keputusan yang dibutuhkan disetujui.
5. **Evaluasi** — bandingkan performa channel dari data sinkronisasi dan data
   langsung, catat metrik manual, dan telusuri Riwayat batch/long-form
   untuk log proses periode mana pun.

Dokumen pendukung di repository:

- [docs/cloudflare-backend.md](docs/cloudflare-backend.md) — setup dan
  keamanan backend Worker, data langsung, papan produksi, penjaga ringan.
- [docs/task-bridge.md](docs/task-bridge.md) — jembatan tugas dashboard.
- [docs/channel-data-workflow.yml](docs/channel-data-workflow.yml) — template
  workflow sinkronisasi data channel.
- [DESIGN.md](DESIGN.md) dan [PRODUCT.md](PRODUCT.md) — arah visual,
  aturan anti-slop, dan konteks produk.

## 🚀 Deployment

Tiga bagian diterbitkan terpisah:

**1. Frontend (GitHub Pages).** Workflow
`.github/workflows/deploy-pages.yml` membangun dashboard setiap push ke
branch `main`, lalu menerbitkannya ke GitHub Pages. Aktifkan sekali di
repository melalui **Settings → Pages → Build and deployment → Source:
GitHub Actions**.

**2. Backend (Cloudflare Worker).** Kode Worker ada di
[`backend/cloudflare-worker.js`](backend/cloudflare-worker.js) dan ditempel
manual ke Worker di akun Cloudflare pemilik, dengan binding KV `TASKS_KV`.
Secret yang dipasang di Worker (nama saja; nilainya tidak pernah masuk repo):

```text
DASHBOARD_PASSPHRASE   KURO_TOKEN
YOUTUBE_API_KEY        YOUTUBE_CLIENT_ID     YOUTUBE_CLIENT_SECRET
TIKTOK_CLIENT_KEY      TIKTOK_CLIENT_SECRET
FACEBOOK_APP_ID        FACEBOOK_APP_SECRET
```

Refresh token TikTok/YouTube dan Page token Facebook tinggal di KV privat
backend. Panduan lengkapnya di
[docs/cloudflare-backend.md](docs/cloudflare-backend.md).

**3. Sinkronisasi data channel (GitHub Actions).** Salin
`docs/channel-data-workflow.yml` menjadi
`.github/workflows/sync-channel-data.yml`, pasang secret `BUFFER_API_KEY`
dan `YOUTUBE_API_KEY` di **Settings → Secrets and variables → Actions**,
lalu jalankan workflow **Sync channel data** sekali. Sesudah itu workflow
berjalan tiap 4 jam, memperbarui `public/channel-data.json`, dan Pages
menerbitkan ulang dashboard. Metrik Buffer diperbarui harian dan bisa
terlambat sampai sekitar 24 jam; data langsung backend menutup celah itu
setelah login.

## ⛏️ Built Using

- [React](https://react.dev/) — komponen dan state UI
- [Vite](https://vite.dev/) — development server dan build
- [Three.js](https://threejs.org/) — kantor 3D dan animasi employee
- [Lucide](https://lucide.dev/) — ikon UI
- [Comfortaa](https://fonts.google.com/specimen/Comfortaa) — font UI
- [Cloudflare Workers + KV](https://developers.cloudflare.com/workers/) —
  backend tugas, sesi login, preview final, data channel langsung
- [GitHub Pages + Actions](https://docs.github.com/en/actions) — hosting
  frontend dan sinkronisasi data terjadwal
- [Buffer API](https://buffer.com/developers) — antrean dan metrik
  TikTok/Facebook
- [YouTube Data API + OAuth](https://developers.google.com/youtube/v3) —
  statistik publik dan antrean terjadwal Studio
- [TikTok Display API](https://developers.tiktok.com/) — profil dan video
  langsung
- [Facebook Graph API](https://developers.facebook.com/docs/graph-api/) —
  follower Page, Reels, dan insights

## ✍️ Authors

- **Tahukah Pikiran** — pemilik channel dan produk
- **Kuro** — pengembangan dashboard, backend, dan rutinitas produksi

## 🎉 Acknowledgements

- Format README mengikuti template Standard dari
  [The-Documentation-Compendium](https://github.com/race2infinity/The-Documentation-Compendium).
- Skill desain dan penulisan anti-slop yang dipakai selama pengembangan:
  Impeccable, Hallmark, Taste Skill, Anti-Slop, Humanizer, Stop Slop,
  No AI Slop, dan Avoid AI Writing.
- Buffer, Google/YouTube, TikTok, Meta/Facebook, dan Cloudflare atas API dan
  platform gratis yang dipakai dashboard ini.

## 📄 License

Kode repository ini berlisensi [MIT](LICENSE). Lisensi tersebut hanya
berlaku untuk kode dan dokumentasi di repository ini. Nama dan logo
Tahukah Pikiran, data channel, akun, token, dan kredensial tidak ikut
dilisensikan atau diberikan.
