# Jembatan tugas dashboard ke Muse

Dashboard statis tidak bisa menulis ke server tanpa token di frontend, jadi
antrean tugas memakai GitHub Issues sebagai kotak masuk:

1. User membuat tugas di dashboard. Dashboard membuka halaman New Issue
   GitHub dengan judul dan isi yang sudah terisi. User menekan Submit.
2. Kuro (Muse) memeriksa issue terbuka berawalan `[Dashboard]` secara
   berkala. Hanya issue dari akun `tahukahpikiran` yang dikerjakan; issue
   dari akun lain diabaikan karena repo ini publik.
3. Setelah dikerjakan, Kuro menulis status dan hasil ke `public/tasks.json`,
   push ke `main`, lalu menutup issue dengan komentar ringkasan.
4. Dashboard membaca `tasks.json` dan menampilkan tugas dari Kuro berdampingan
   dengan tugas lokal browser.

Status tugas: menunggu, dikerjakan, persetujuan, selesai, gagal.
