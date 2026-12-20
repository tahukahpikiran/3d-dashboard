#!/usr/bin/env node
/**
 * Tukar kode otorisasi TikTok (dari halaman callback) menjadi token.
 *
 * Jalankan di komputer/server sendiri, BUKAN di frontend dan BUKAN lewat chat:
 *
 *   TIKTOK_CLIENT_KEY=... \
 *   TIKTOK_CLIENT_SECRET=... \
 *   TIKTOK_AUTH_CODE=... \
 *   npm run tiktok:exchange
 *
 * Kode otorisasi bersifat sekali pakai dan berumur pendek, jadi tukar segera
 * setelah halaman callback menampilkan kode. Hasil refresh_token simpan ke
 * password manager lalu pasang sebagai GitHub Secret TIKTOK_REFRESH_TOKEN
 * (bersama TIKTOK_CLIENT_KEY dan TIKTOK_CLIENT_SECRET). Jangan kirim token
 * atau client secret ke chat, dan jangan commit ke repository.
 */
import { access } from 'node:fs/promises';
import { saveTikTokRefreshToken, TIKTOK_TOKEN_STORE_PATH } from './tiktok-token-store.mjs';

const env = process.env;

try {
  await access(TIKTOK_TOKEN_STORE_PATH);
  console.log('Refresh token TikTok sudah tersimpan terenkripsi; penukaran kode dilewati.');
  process.exit(0);
} catch {}
const redirectUri =
  env.TIKTOK_REDIRECT_URI ||
  'https://tahukahpikiran.github.io/3d-dashboard/tiktok-callback.html';

const missing = ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_AUTH_CODE'].filter(
  (name) => !env[name],
);
if (missing.length) {
  console.error(`Variabel belum diisi: ${missing.join(', ')}`);
  console.error('Lihat petunjuk di bagian atas file ini. Nilai rahasia jangan dikirim ke chat.');
  process.exit(1);
}

const response = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    client_key: env.TIKTOK_CLIENT_KEY,
    client_secret: env.TIKTOK_CLIENT_SECRET,
    code: decodeURIComponent(env.TIKTOK_AUTH_CODE),
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  }),
});

const data = await response.json().catch(() => ({}));
if (!response.ok || !data.access_token) {
  const detail = data.error_description || data.error || response.statusText;
  console.error(`Penukaran kode gagal (${response.status}): ${detail}`);
  console.error('Kode mungkin sudah dipakai atau kedaluwarsa. Ulangi otorisasi dari dashboard.');
  process.exit(1);
}

const stored = await saveTikTokRefreshToken(data.refresh_token);
console.log('Otorisasi TikTok berhasil.');
if (stored) {
  console.log('Refresh token disimpan terenkripsi untuk workflow berikutnya.');
} else {
  console.log('Simpan nilai berikut di password manager, lalu pasang sebagai GitHub Secret.');
  console.log(`TIKTOK_REFRESH_TOKEN=${data.refresh_token}`);
}
console.log(`open_id=${data.open_id}`);
console.log(`scope=${data.scope}`);
console.log(`access_token berlaku ${data.expires_in} detik, refresh_token ${data.refresh_expires_in} detik.`);
console.log('\nCatatan: setiap refresh menerbitkan refresh_token baru dan yang lama tidak berlaku.');
console.log('Workflow menyimpan refresh token hasil rotasi dalam bentuk terenkripsi.');
