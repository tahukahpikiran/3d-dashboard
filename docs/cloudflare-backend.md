# Backend Cloudflare realtime

Kode Worker ada di `backend/cloudflare-worker.js`. Dashboard menulis tugas
langsung ke Worker (tanpa GitHub Issue) dan membaca status tiap 5 detik.
Kuro tidak lagi memeriksa antrean tiap 5 menit: penjaga ringan memeriksa
penanda perubahan `GET /wake-version` tiap menit dan hanya membangunkan
Kuro bila nomor versinya berubah, dengan pemeriksaan cadangan tiap 6 jam
sebagai jaring pengaman.

## Setup sekali (dashboard Cloudflare)

1. Daftar/masuk ke https://dash.cloudflare.com (gratis).
2. Workers & Pages -> Create -> Worker, nama `tahukah-pikiran-tasks`, Deploy.
3. Edit code: hapus isi bawaan, tempel seluruh isi `backend/cloudflare-worker.js`, Deploy.
4. Storage & Databases -> KV -> Create namespace, nama `tahukah-tasks`.
5. Worker -> Settings -> Bindings -> Add -> KV namespace:
   variable name `TASKS_KV`, pilih namespace `tahukah-tasks`.
6. Worker -> Settings -> Variables and Secrets -> Add secret:
   `DASHBOARD_PASSPHRASE` = kata sandi buatanmu (simpan di password manager).
   `KURO_TOKEN` = token acak panjang lain (simpan di password manager).
7. Salin URL Worker, bentuknya `https://tahukah-pikiran-tasks.<subdomain>.workers.dev`.
8. Di dashboard: menu Data -> Backend realtime -> isi URL Worker dan kata
   sandi dashboard, tekan Login. Sesi berlaku 5 hari. Lakukan di tiap perangkat.
9. Beri tahu Kuro URL Worker-nya di chat. KURO_TOKEN jangan dikirim lewat
   chat; Kuro akan meminta jalur aman untuk menerimanya.

Tanpa login backend, tugas tidak bisa dikirim dari dashboard.

## Keamanan dan hak akses

- Login dashboard: menu Data -> Backend realtime -> isi URL Worker dan kata
  sandi, tekan Login. Backend memberi token sesi berumur **5 hari**; kata
  sandi tidak disimpan di browser. Ada tombol Keluar dan Keluar dari semua
  perangkat untuk mencabut sesi.
- Kata sandi hanya dipakai untuk login. Permintaan tugas memakai token sesi.
- Hak akses terpisah tegas:
  - Sesi dashboard: membuat dan membaca tugas, melihat audit, logout.
    Tidak bisa mengubah status atau hasil tugas.
  - KURO_TOKEN: membaca tugas dan mengubah status/hasil.
    Tidak bisa membuat tugas atas nama user.
- Login gagal 5 kali dari IP yang sama dalam 15 menit mengunci login dari
  IP itu selama 30 menit. Maksimal 30 tugas per jam per sesi.
- Tugas sensitif (mengandung kata seperti posting, jadwalkan, hapus,
  kirim email/pesan, bayar, ubah pengaturan, push, deploy) otomatis
  berstatus `persetujuan` dan hanya dikerjakan setelah user menyetujui di
  chat Muse.
- Audit log mencatat login sukses/gagal, logout, tugas dibuat, dan perubahan
  status (100 entri terakhir lewat GET /audit dengan sesi dashboard).
  Polling status tidak diaudit.
- Dashboard memeriksa status tiap 5 detik saat tab aktif dan 30 detik saat
  tab tersembunyi, agar hemat kuota.

## Batas gratis Cloudflare

Paket Workers Free: 100.000 request/hari, KV 100.000 baca/hari,
1.000 tulis/hari, penyimpanan 1 GB. Pemakaian dashboard ini jauh di bawah
batas itu. Bila batas terlampaui, layanan berhenti sementara sampai reset
harian (00.00 UTC), bukan otomatis menagih. Biaya baru muncul bila user
sendiri upgrade ke paket berbayar.

## Data channel langsung (YouTube, TikTok, dan Facebook)

Antrean dan metrik Buffer tetap disinkronkan 4 jam sekali lewat GitHub
Actions karena kuota Buffer Free (3.000 request per 30 hari) dan metrik
Buffer diperbarui harian. YouTube, TikTok, dan Facebook Page langsung
ditarik backend saat diminta:

1. Di Cloudflare Worker -> Settings -> Variables and Secrets, tambahkan
   secret `YOUTUBE_API_KEY`, `TIKTOK_CLIENT_KEY`, dan
   `TIKTOK_CLIENT_SECRET`. Nilai yang sama seperti GitHub Secret boleh
   dipakai untuk YouTube dan client key/secret TikTok.
2. Tempel ulang `backend/cloudflare-worker.js` terbaru, Deploy.
3. Login di dashboard menu Data -> Backend realtime. Bagian
   **Data channel langsung** menunjukkan status YouTube dan TikTok.
4. Hubungkan TikTok: tekan **Hubungkan TikTok**, masukkan Client key
   sandbox di halaman otorisasi, login sebagai @tahukahpikiran, salin kode
   otorisasi dari halaman callback, tempel ke field kode di menu Data,
   tekan **Simpan kode**. Kode hanya berlaku sekali dan cepat kedaluwarsa.
5. Buka menu Evaluasi: data langsung dimuat otomatis dan menimpa angka
   YouTube/TikTok dari sinkronisasi. Tombol muat ulang menarik data segar.

Backend meng-cache hasil 10 menit di KV. Muat paksa (`force`) dibatasi
1 kali per 2 menit per sesi. Semua tetap di paket gratis Cloudflare:
request hanya terjadi saat dashboard dibuka atau tombol muat ulang ditekan.

### Kepemilikan refresh token TikTok

Refresh token TikTok berotasi: setiap dipakai, token lama langsung tidak
berlaku dan diganti baru. Karena itu token hanya boleh dimiliki **satu**
sistem, yaitu backend Cloudflare ini (disimpan di KV privat akunmu).
Workflow GitHub Actions tidak lagi memakai TikTok. Di workflow aktif
`.github/workflows/sync-channel-data.yml`, kosongkan atau hapus env dan
secret TikTok (`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`,
`TIKTOK_REFRESH_TOKEN`, `TIKTOK_AUTH_CODE`, `TIKTOK_TOKEN_ENCRYPTION_KEY`)
dan langkah `tiktok:exchange`. Data TikTok lama di `channel-data.json`
menjadi cadangan; angka segar dari backend menimpanya di dashboard.

## Antrean terjadwal YouTube Studio (OAuth)

Video YouTube terjadwal di YouTube Studio tidak terbaca API key (data
privat akun) dan tidak lewat Buffer lagi. Backend membacanya lewat OAuth
dengan izin hanya membaca `https://www.googleapis.com/auth/youtube.readonly`.
Antrean hanya tampil untuk sesi login dashboard di menu Jadwal; data publik
sinkronisasi 4 jam tidak memuatnya. Refresh token disimpan di KV privat
akun Cloudflare (`youtube-refresh`), tanpa enkripsi tambahan.

Setup sekali:

1. Google Cloud Console, pakai project yang sama dengan YouTube Data API
   key yang sudah ada. Pastikan YouTube Data API v3 aktif.
2. APIs & Services -> OAuth consent screen: isi nama aplikasi dan email,
   lalu **Publish app** (keluar dari mode Testing). Tanpa publish, refresh
   token kedaluwarsa tiap 7 hari. Aplikasi tidak perlu verifikasi Google
   untuk akun sendiri; saat menghubungkan akan muncul peringatan aplikasi
   belum terverifikasi, lanjutkan lewat tautan lanjutan lalu izinkan.
3. APIs & Services -> Credentials -> Create credentials -> OAuth client ID,
   tipe **Web application**. Authorized redirect URIs isi persis:
   `https://tahukahpikiran.github.io/3d-dashboard/youtube-callback.html`
4. Salin Client ID dan Client secret ke password manager. Jangan kirim
   lewat chat.
5. Cloudflare Worker -> Settings -> Variables and Secrets, tambahkan
   secret `YOUTUBE_CLIENT_ID` dan `YOUTUBE_CLIENT_SECRET`.
6. Tempel ulang `backend/cloudflare-worker.js` terbaru, Deploy.
7. Login dashboard menu Data -> Backend realtime -> bagian
   **Antrean YouTube Studio** -> **Hubungkan YouTube**: masukkan Client ID,
   login akun Google pemilik channel, izinkan, salin kode dari halaman
   callback, tempel ke field kode, tekan **Simpan kode**. Kode hanya
   berlaku sekali dan cepat kedaluwarsa.
8. Buka menu Jadwal -> Antrean dari API: video terjadwal YouTube tampil
   sejajar antrean TikTok/Facebook Buffer, draft tampil terpisah.

Backend meng-cache antrean 10 menit di KV; muat paksa dibatasi 1 kali per
2 menit per sesi. Bila izin dicabut atau kedaluwarsa, dashboard meminta
hubungkan ulang. Backend tidak bisa mengupload, mengubah, atau menghapus
video: izinnya hanya membaca.

## Facebook Page langsung (Graph API)

Backend membaca Page Tahukah Pikiran lewat Facebook Graph API dengan izin
baca saja: `pages_show_list`, `pages_read_engagement`,
`pages_read_user_content`, dan `read_insights`. Yang dibaca: nama Page,
follower, Reels terbaru beserta views insights bila tersedia, dan insights
Page dasar. Antrean posting Facebook tetap lewat Buffer; backend tidak
meminta izin posting dan tidak bisa memposting, mengubah, atau menghapus
konten. Page access token disimpan di KV privat (`facebook-page`), tanpa
enkripsi tambahan, dan data langsung hanya tampil untuk sesi login.

Setup sekali:

1. Meta for Developers -> app **Tahukah Pikiran Dashboard** (App ID
   `28441338868876318`). Tambahkan produk/use case Facebook Login atau
   "Manage everything on your Page", lalu aktifkan izin
   `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`,
   dan `read_insights`. Selama app dalam mode development, izin itu bisa
   dipakai akun pemilik app/Page tanpa app review.
2. Di pengaturan Facebook Login, isi **Valid OAuth Redirect URIs** persis:
   `https://tahukahpikiran.github.io/3d-dashboard/facebook-callback.html`
3. App settings -> Basic: App Domains `tahukahpikiran.github.io`, Privacy
   Policy URL `https://tahukahpikiran.github.io/3d-dashboard/privacy.html`,
   Terms of Service URL
   `https://tahukahpikiran.github.io/3d-dashboard/terms.html`.
4. Salin App ID dan App Secret ke password manager. Jangan kirim App
   Secret lewat chat.
5. Cloudflare Worker -> Settings -> Variables and Secrets, tambahkan
   secret `FACEBOOK_APP_ID` dan `FACEBOOK_APP_SECRET`.
6. Tempel ulang `backend/cloudflare-worker.js` terbaru, Deploy. Binding
   `TASKS_KV` dan secret lain tidak berubah.
7. Login dashboard menu Data -> Koneksi -> Facebook -> **Hubungkan
   Facebook**: login profil pengelola Page Tahukah Pikiran, izinkan, salin
   kode dari halaman callback, tempel ke field kode, tekan **Simpan kode**.
   Kode hanya berlaku sekali dan cepat kedaluwarsa.
8. Backend menukar kode menjadi Page access token Page Tahukah Pikiran
   (Page ID `1443747985496816` dipilih bila ada di daftar Page akun itu)
   dan menyimpannya di KV privat. Buka menu Evaluasi untuk melihat follower
   dan Reels langsung; antrean Facebook tetap dari Buffer.

Backend meng-cache data langsung 10 menit di KV; muat paksa dibatasi
1 kali per 2 menit per sesi. Bila izin dicabut atau token tidak berlaku,
dashboard meminta hubungkan ulang dan data Facebook sementara kembali
lewat Buffer.

## Lampiran hasil tugas

Hasil tugas yang berupa file (naskah, laporan, gambar, video, PDF) tidak
cukup dilaporkan sebagai path lokal workspace Kuro. Kuro mengunggahnya
sebagai lampiran hasil dan tugas menunjuk lampiran itu, sehingga user bisa
membukanya lewat tombol **Lihat hasil** di Papan tugas dan tab Tugas
employee, lalu mengunduhnya. Ringkasan teks hasil tetap tampil seperti
biasa.

- `PUT /attachments/:key` dan `DELETE /attachments/:key` hanya
  `KURO_TOKEN`; `GET /attachments/:key` hanya sesi login dashboard.
  Token sesi dikirim lewat header Authorization, tidak pernah di URL.
- Isi file disimpan di KV privat `attachment:<key>`, metadata nama, tipe,
  ukuran, dan waktu unggah di `attachment-meta:<key>`. Audit mencatat
  unggah/hapus tanpa isi file.
- Tipe yang diterima: `md`/`txt`/`json` maks 2MB, `png`/`jpg`/`webp`
  maks 10MB, `mp4`/`pdf` maks 24MB. HTML, JS, dan SVG aktif ditolak,
  dan tanda tangan isi file dicocokkan dengan ekstensinya. Markdown
  dirender dashboard sebagai teks aman tanpa HTML mentah.
- Tugas menunjuk lampiran lewat `resultAttachments` (maks 10) pada
  `PATCH /tasks/:id` oleh `KURO_TOKEN`; sesi dashboard tidak bisa
  mengubahnya.

```text
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py attach-result <task-id> <file> --status selesai --result "Ringkasan hasil"
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py attachment-upload <key> <file>
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py attachment-delete <key>
```

`attach-result` mengunggah file lalu memasangnya ke tugas dalam satu
perintah, mempertahankan lampiran lain yang sudah ada.

## Jadwal kerja Kuro

Jadwal kerja tampil di tab **Tugas** employee penanggung jawabnya
(misalnya cek pra-tayang dan pasca-tayang di tab Mona), bukan di menu
Jadwal yang khusus antrean posting channel. Daftarnya
disimpan backend di KV `work-schedules` dan hanya terbaca sesi login
dashboard lewat `GET /schedules`; publik tidak melihatnya.

Kuro menyinkronkan daftarnya dengan token khusus Kuro:

```text
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py schedules-sync <file.json>
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py schedule-update <id> --status selesai --result "ringkasan"
```

Sinkronisasi mengganti seluruh daftar (maks 100 jadwal). Status yang
dipakai: `menunggu`, `dikerjakan`, `selesai`, `bermasalah`. Perintah
terjadwal yang diberikan lewat dashboard dibuatkan cron oleh Kuro lalu
disinkronkan ke daftar ini, dan hasil kerjanya dilaporkan kembali lewat
`schedule-update` dengan id yang sama.

Tugas sensitif yang dibuat dari dashboard berstatus `persetujuan`.
Persetujuan diberikan langsung di dashboard lewat tombol Setujui/Tolak
pada papan tugas (`POST /tasks/:id/approve` dan `/reject`, hanya sesi
login; token Kuro ditolak). Setujui mengubah status menjadi `menunggu`
dengan `approvedAt`, lalu Kuro mengerjakannya; Tolak mengubah status
menjadi `gagal` dengan hasil "Ditolak dari dashboard". Persetujuan tidak
perlu lewat chat kecuali urgent.

## Papan produksi dan preview video final

Pekerjaan rutin tampil di tab **Tugas** employee penanggung jawabnya:
jadwal kerja dari `GET /schedules` (misalnya cek pra/pasca-tayang milik
Mona) dan tahap batch 5 hari (naskah Rara, produksi Nino, QC Qila,
penjadwalan Saka, tayang Mona, evaluasi Arka) dari KV
`production-batches` lewat `GET /batches`, hanya sesi login. Modal
**Tugas** menampilkan ringkasan batch ringkas (progres 7 tahap dan daftar
video) serta bagian Menunggu konfirmasimu untuk video final; tidak ada
menu Produksi tersendiri. Menu Jadwal khusus antrean posting channel. Kuro menulis
batch lewat `PUT /batches` dan memperbarui tahap/video lewat
`PATCH /batches/:id` dengan token khusus Kuro.

Preview video final disimpan sementara di KV yang sama
(`preview:<key>`, maks 24MB per file, `video/mp4`): Kuro mengunggah dan
menghapusnya, sesi login yang memutarnya. Token sesi dikirim lewat header
Authorization, tidak pernah di URL. Preview dihapus setelah batch
terjadwal agar KV tetap kecil. Konfirmasi akhir hanya dari dashboard:
`POST /batches/:id/videos/:videoId/approve` dan `/revise` (dengan catatan
revisi); token Kuro ditolak. Bila semua video disetujui, tahap konfirmasi
selesai dan penjadwalan jalan otomatis lewat jembatan tugas.

```text
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py batches-sync <file.json>
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py batch-update <batch-id> <patch.json>
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py preview-upload <preview-key> <video.mp4>
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py preview-delete <preview-key>
```

## Papan produksi long-form

Episode panjang tampil di modal **Tugas** tab **Long-form**, bukan menu
tersendiri. Datanya disimpan backend di KV `longform-episodes` dan hanya
terbaca sesi login lewat `GET /longform`; publik tidak melihatnya. Kuro
menulis lewat `PUT /longform` dan memperbarui tahap/bab lewat
`PATCH /longform/:id` dengan token khusus Kuro.

Tahap episode: Struktur narasi (Laras + Rara), Tes adegan (Nino),
Persetujuan gaya (user, gerbang), Produksi per bab (Nino), QC (Qila),
Konfirmasi final (user, gerbang), Penjadwalan (Saka), Tayang (Mona), dan
Evaluasi (Arka). Laras produsernya: mengoordinasikan pekerja lain, bukan
merangkap semua. Bab episode membawa status, rentang waktu, kata kunci
layar, catatan, dan lampiran. Tahap long-form aktif tampil juga di tab
Tugas employee penanggung jawabnya, dan episode lama tetap bisa dibuka di
tab Long-form serta Evaluasi -> Riwayat -> Riwayat long-form; log tidak
dihapus.

Lampiran tahap/bab memakai sistem attachments KV yang sama (md/png/mp4/pdf
dan tipe lain yang diterima lampiran hasil tugas). Gerbang Persetujuan
gaya dan Konfirmasi final hanya diputuskan sesi login dashboard:
`POST /longform/:id/gates/:stageKey/approve` dan `/revise` (catatan revisi
tercatat, keputusan ulang ditolak 409, token Kuro ditolak 403). Keputusan
gerbang menaikkan `wake-version` agar penjaga ringan membangunkan Kuro;
audit mencatat keputusan tanpa isi file dan tanpa catatan revisi.

```text
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py longform-sync <file.json>
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py longform-update <episode-id> <patch.json>
```

Sinkronisasi mengganti seluruh daftar (maks 24 episode, maks 40 bab per
episode). Seed Episode 1 ada di `docs/longform-episode-01-seed.json`:
struktur narasi selesai dengan lampiran naskah yang sama seperti tugas
Laras, tes adegan hook 0:00-0:30 menunggu, gaya stickman v12 belum
disetujui, dan tanggal tayang belum ditentukan. Seed hanya dijalankan
setelah Worker terbaru terdeploy dan endpoint `/longform` aktif.


## Penanda perubahan dan penjaga ringan

`GET /wake-version` adalah satu-satunya endpoint publik selain `/health`.
Isinya hanya `{"version": <angka>}`: tanpa isi tugas, judul video,
catatan revisi, atau waktu detail. Nomor versi naik hanya pada aksi user
dari sesi dashboard: membuat tugas, menyetujui/menolak tugas sensitif,
menyetujui video final, meminta revisi video, dan memutuskan gerbang
long-form. Perubahan oleh token Kuro (status/hasil tugas, sinkronisasi
jadwal/batch/long-form, unggah/hapus
preview) tidak menaikkan versi, jadi Kuro tidak membangunkan dirinya
sendiri berulang-ulang. Respons di-cache 30 detik agar panggilan
beruntun tidak menghabiskan kuota; perubahan tetap terdeteksi sekitar
semenit oleh penjaga yang memeriksa tiap menit.

Kuota: pemeriksaan tiap menit sekitar 1.440 request dan 1.440 baca KV
per hari, jauh di bawah batas gratis 100.000 request dan 100.000 baca
KV per hari. Tulis KV hanya bertambah satu per aksi user di atas, jauh
di bawah batas 1.000 tulis per hari. Tetap paket gratis, tanpa secret
baru; bila kuota terlampaui layanan berhenti sementara sampai reset,
bukan menagih.

Mengaktifkan versi Worker ini: buka Cloudflare dashboard -> Workers &
Pages -> Worker dashboard -> Edit code, hapus isi lama, tempel seluruh
isi terbaru `backend/cloudflare-worker.js` dari repo, lalu Deploy.
Binding `TASKS_KV` dan semua secret yang sudah ada tidak berubah dan
tidak perlu dibuat ulang. Sesudah Deploy, kabari Kuro agar endpoint
diperiksa dan penjaga ringannya diaktifkan. Pemeriksaan cadangan tiap
6 jam tetap jalan sebagai jaring pengaman bila penjaga macet.

## Adegan Google Flow serba cloud dan manual cadangan

Adegan kunci long-form digenerate di Google Flow memakai kredit gratis
harian; Flow tidak punya API resmi dan tidak dibuat wrapper cookie/script
otomatisasi Flow. Jalur utama serba cloud: user menekan **Generate via
Kuro (cloud)** per adegan atau tombol batch prioritas 1-5 di dashboard.
Klik itu persetujuan eksplisit pemakaian kredit (estimasi Veo 3.1 Lite
8 detik = 10 kredit per adegan; backend menolak perintah dobel dan
membatasi perintah maks 50 kredit per hari WIB; perintah bisa dibatalkan
sebelum Kuro mulai). Backend hanya mencatat perintah
(`POST /flow-scenes/:episodeId/:sceneId/generate-cloud`,
`POST /flow-scenes/:episodeId/generate-cloud-priority`,
`POST .../generate-cloud/cancel`, hanya sesi login, menaikkan
wake-version dan menulis log proses); eksekusi generate dilakukan Kuro
dari browser cloud memakai sesi login akun channel, hasilnya diunduh ke
workspace cloud, di-QC, lalu diupload ke slot adegan lewat
`POST /kuro/flow-scenes/:episodeId/:sceneId/clip-upload` (token Kuro,
MP4 maks 24 MB dicek signature) sehingga status menjadi terupload
menunggu keputusan user. Kuro membaca antrean perintah lewat
`GET /kuro/flow-generate-queue` dan menandai mulai/gagal lewat
`POST /kuro/flow-scenes/:episodeId/:sceneId/generate-cloud/start|fail`.
Worker hook/cron yang tidak punya live browser tidak boleh menandai
perintah mulai/gagal; ia hanya melaporkan perintah aktif ke main agent
yang menjalankan browser cloud. Bila perintah terlanjur ditandai gagal
oleh handler tanpa browser, Kuro memulihkannya lewat
`POST /kuro/flow-scenes/:episodeId/:sceneId/generate-cloud/resume`
(hanya perintah gagal dari dashboard yang belum punya klip;
`requestedAt` dan estimasi kredit dipertahankan agar batas harian tidak
dobel). Tidak ada file yang diunduh ke perangkat user. Jalur manual tetap
cadangan: user generate sendiri di Flow lalu upload klip/ZIP. Dashboard tab Long-form menampilkan daftar
adegan per bab dengan prompt siap salin, tombol Generate via Kuro
(cloud) dan batch prioritas, tombol Buka Google Flow, slot
upload klip MP4 hasil unduhan (maks 24 MB, tersimpan sebagai attachment
KV), preview klip, serta keputusan Setujui / Minta generate ulang per
adegan. Data adegan di KV privat `flow-scenes`; `GET /flow-scenes` hanya
sesi login. Kuro menulis daftar/prompt lewat `PUT /flow-scenes` dan
`PATCH /flow-scenes/:episodeId/:sceneId` dengan token khusus Kuro,
membaca metadata lewat `GET /kuro/flow-scenes`, dan mengunduh klip
terupload lewat `GET /kuro/flow-scenes/:episodeId/:sceneId/clip` untuk QC
dan perakitan. Kuro tidak bisa menyetujui adegan; sinkronisasi dan patch
mempertahankan status, klip, catatan, dan riwayat keputusan user. Upload
klip dan keputusan user menaikkan penanda wake-version dan menulis entri
log proses otomatis.

Seed paket Episode 1 (18 adegan kunci, 8 detik per klip) ada di
`docs/flow-scenes-episode-01-seed.json` dan sudah terpasang. Pasang ulang
hanya bila perlu; sinkronisasi mempertahankan status, perintah cloud,
klip, dan keputusan user:

```text
python3 ~/workspace/custom-connectors/custom.tahukah-tasks/bin/tasks.py flow-sync docs/flow-scenes-episode-01-seed.json
```

Sebelum Worker terbaru terdeploy, endpoint adegan Flow menjawab 404 dan
dashboard menampilkan catatan menunggu deploy, bukan error mentah.
Mengaktifkan versi Worker ini sama seperti di atas: tempel seluruh isi
terbaru `backend/cloudflare-worker.js`, lalu Deploy; binding dan secret
yang sudah ada tidak berubah dan tidak ada secret baru.

Mengurangi upload manual: Flow hanya menyediakan Download aset/proyek
ZIP, Share link, dan upload YouTube; tidak ada simpan langsung ke Drive,
jadi tidak dibuat watcher Drive yang tetap mengharuskan download lalu
upload ke Drive. Jalur yang dibangun: user mengunduh ZIP
project/collection Flow sekali setelah generate hari itu dan mengupload
ZIP itu sekali di tab Long-form. Ekstraksi dilakukan di browser dashboard
(bukan Worker gratis): batas ZIP 150 MB dan 60 entri, hanya MP4 maks
24 MB per klip dengan signature ftyp valid, nama entri hanya basename
(anti path traversal). Dashboard memasangkan klip urut nama file ke
adegan menunggu urut prioritas, user memeriksa/mengubah pasangan di
preview, dan hanya setelah konfirmasi MP4 hasil ekstrak diupload
otomatis ke slot adegan masing-masing. Slot upload MP4 tunggal tetap ada.
Link Share Flow per adegan bisa dicatat sebagai metadata cadangan lewat
`POST /flow-scenes/:episodeId/:sceneId/share-link` (sesi login, hanya
host labs.google/flow.google); link tidak pernah di-fetch atau di-scrape,
dan klip tetap perlu diupload agar bisa dirakit.
