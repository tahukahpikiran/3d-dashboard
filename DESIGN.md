# Design

## Direction

Kantor produksi satu baris. Tujuh ruangan divisi berjajar dan menghadap ke
depan, dengan koridor, meja rapat, lounge, dan pantry di area depan. Kantor
mengisi layar sejak halaman dibuka. Tugas, jadwal, evaluasi, dan data dibuka
lewat modal. Rincian di dalam modal memakai accordion.

## Typography

- Display: Comfortaa
- Body/UI: Comfortaa
- Angka memakai tabular numerals bila tersedia.

## Color

- Background utama / Deep Slate: `#12151C`
- Surface / Card / Charcoal Blue: `#1B202B`
- Teks utama / Soft Cloud: `#F1F5F9`
- Teks sekunder / Cool Gray: `#94A3B8`
- Aksen utama / Mint Breeze: `#5EEAD4`
- Aksen sekunder / Soft Sky: `#7DD3FC`

Semua warna UI dideklarasikan sebagai token di `src/styles.css`.

## Rules

- Kantor menjadi tampilan utama, bukan panel di tengah halaman panjang.
- Satu baris ruangan menghadap ke depan agar employee mudah dipindai.
- Modal untuk pekerjaan yang butuh fokus. Accordion untuk rincian.
- Tanpa emoji sebagai ikon.
- Tanpa eyebrow atau label kapital berjarak lebar di atas heading.
- Tanpa gradasi dekoratif, glassmorphism, blob background, atau kartu membulat
  di mana-mana.
- Animasi ringan pada header, dock employee, modal, dan accordion.
- Gerak employee default hidup di desktop dan ponsel, dengan tombol Gerak
  Hidup/Mati yang jelas. Preferensi reduced motion tetap mematikan animasi UI.
- Status dan integrasi yang belum terhubung ditulis apa adanya.
- Fokus keyboard terlihat dan reduced motion dihormati.

## Design skills used

- Taste Skill: https://github.com/Leonxlnx/taste-skill
- Anti-Slop: https://github.com/miqdadbadjuber/anti-slop
- Impeccable: https://github.com/pbakaus/impeccable
- Hallmark: https://github.com/nutlope/hallmark
- Humanizer: https://github.com/blader/humanizer
- Stop Slop: https://github.com/hardikpandya/stop-slop
- No AI Slop: https://github.com/petergyang/no-ai-slop
- Avoid AI Writing: https://github.com/conorbronsdon/avoid-ai-writing
