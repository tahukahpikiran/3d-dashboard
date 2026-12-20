# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Pemilik channel Tahukah Pikiran yang memantau produksi konten psikologi
faceless dan memberi tugas tanpa membuka chat untuk pekerjaan rutin.

## Product Purpose

Dashboard menjadi ruang kontrol produksi: memilih employee berdasarkan peran,
mengirim instruksi, memantau antrean dan persetujuan, melihat jadwal posting,
serta membaca data API channel dan mencatat metrik manual untuk evaluasi.

## Positioning

Kantor 3D bukan dekorasi generik; ia adalah peta kerja tujuh peran nyata dalam
alur Tahukah Pikiran, dari riset sampai evaluasi dan long-form. Tujuh ruangan
divisi berjajar dalam satu baris dan menghadap ke depan. Employee terlihat
berjalan serta beraktivitas di meja, papan divisi, rak arsip, meja rapat, dan
pantry. Kantor mengisi layar. Panel kerja dibuka lewat modal dan accordion.

## Operating Context

Video utama dan Part 2 diterbitkan setiap hari di YouTube, TikTok, dan
Facebook. Jadwal WIB: utama 12.30, 14.00, 15.00; Part 2 18.30, 19.30, 20.30.
Video final harus disetujui sebelum dijadwalkan.

## Capabilities and Constraints

Tugas dan metrik manual disimpan di localStorage. Data channel dibaca dari
`channel-data.json` hasil sinkronisasi Buffer/YouTube/TikTok/Facebook di
server atau GitHub Actions. Sampai kredensial dipasang dan sinkronisasi
pertama berhasil, statusnya ditulis menunggu kredensial, bukan live. API key
tidak boleh berada di frontend.

## Brand Commitments

Nama channel Tahukah Pikiran. Bahasa antarmuka Bahasa Indonesia. Palet saat ini
memakai kertas hangat, tinta cokelat-hitam, rust, ochre, olive, dan biru
redup. Tipografi memakai Fraunces dan Instrument Sans. Tampilan tidak boleh
terlihat seperti template SaaS generik.

## Evidence on Hand

Jadwal posting dan pembagian peran berasal dari alur produksi channel yang
sudah berjalan. Tidak ada metrik live, testimoni, atau angka performa yang
boleh dikarang.

## Product Principles

- Tugas dan keputusan persetujuan lebih penting daripada dekorasi.
- Status harus jujur: lokal, menunggu, gagal, dan belum terhubung dibedakan.
- Employee mewakili tanggung jawab nyata, bukan persona kosong.
- Evaluasi hanya memakai data yang dicatat atau terhubung secara sah.

## Accessibility & Inclusion

Kontrol harus dapat dipakai dengan keyboard, fokus terlihat, teks terbaca,
dan gerakan menghormati preferensi reduced motion.
