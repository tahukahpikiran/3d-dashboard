# Backend Cloudflare realtime

Kode Worker ada di `backend/cloudflare-worker.js`. Dashboard menulis tugas
langsung ke Worker (tanpa GitHub Issue), membaca status tiap 5 detik, dan
Kuro memeriksa antrean tiap 5 menit lalu menulis status/hasil kembali.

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
8. Di dashboard: menu Data -> Backend realtime -> isi URL Worker dan
   DASHBOARD_PASSPHRASE, tekan Simpan & uji. Lakukan di tiap perangkat.
9. Beri tahu Kuro URL Worker-nya di chat. KURO_TOKEN jangan dikirim lewat
   chat; Kuro akan meminta jalur aman untuk menerimanya.

Tanpa backend ini, dashboard tetap memakai jembatan GitHub Issues.
