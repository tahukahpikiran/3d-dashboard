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
- Catatan metrik manual untuk evaluasi performa.
- Data tersimpan di `localStorage` browser.
- Export dan import data sebagai JSON.
- Adapter backend modular di `src/adapters/aiAdapter.js`.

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
4. Integrasi Buffer dan API platform untuk status serta metrik otomatis.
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
