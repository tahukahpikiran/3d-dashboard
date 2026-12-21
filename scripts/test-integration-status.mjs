/**
 * Uji logika status tab Integrasi: node scripts/test-integration-status.mjs
 */
import assert from 'node:assert/strict';
import { integrationStatus } from '../src/integrationStatus.js';

// Sinkronisasi publik: Buffer + YouTube terhubung, TikTok/Facebook
// langsung tidak ada di file publik (token di backend).
const sync = {
  sources: {
    buffer: { status: 'connected' },
    youtube: { status: 'connected' },
    tiktok: { status: 'not_configured' },
    facebook: { status: 'not_configured' },
  },
  channels: [{ platform: 'facebook' }, { platform: 'tiktok' }, { platform: 'youtube' }],
};
const liveOk = {
  youtube: { status: 'ok' },
  tiktok: { status: 'ok' },
  facebook: { status: 'ok' },
  tiktokConnected: true,
  facebookConnected: true,
};

// Login + semua langsung terhubung: tidak ada lagi "menunggu kredensial".
for (const id of ['buffer', 'youtube', 'tiktok', 'facebook']) {
  const result = integrationStatus(sync, id, { live: liveOk, youtubeQueue: { connected: true }, loggedIn: true });
  assert.equal(result.label, 'Terhubung', id);
  assert.equal(result.tone, 'ok', id);
}
assert.equal(
  integrationStatus(sync, 'muse', { loggedIn: true }).label,
  'Terhubung via backend',
);

// Belum login: jujur, bukan menunggu kredensial yang sudah ada.
assert.equal(integrationStatus(sync, 'tiktok', {}).label, 'Login untuk status langsung');
assert.equal(integrationStatus(sync, 'facebook', {}).label, 'Lewat Buffer');
assert.equal(integrationStatus(sync, 'youtube', {}).label, 'Terhubung (sinkronisasi)');
assert.equal(integrationStatus(sync, 'buffer', {}).label, 'Terhubung');

// Login tapi data langsung belum termuat.
assert.equal(integrationStatus(sync, 'tiktok', { loggedIn: true }).label, 'Memeriksa…');
assert.equal(integrationStatus(sync, 'facebook', { loggedIn: true }).label, 'Memeriksa…');

// Reconnect dan error tampil sesuai keadaan nyata.
assert.equal(
  integrationStatus(sync, 'facebook', { loggedIn: true, live: { facebook: { status: 'reconnect' } } }).label,
  'Perlu hubungkan ulang',
);
assert.equal(
  integrationStatus(sync, 'tiktok', { loggedIn: true, live: { tiktok: { status: 'error' } } }).label,
  'Gagal dibaca',
);
assert.equal(
  integrationStatus(sync, 'youtube', { loggedIn: true, youtubeQueue: { connected: false, status: 'reconnect' } }).label,
  'Perlu hubungkan ulang',
);

// Belum terhubung langsung: Facebook jatuh ke Buffer, TikTok jujur belum.
assert.equal(
  integrationStatus(sync, 'facebook', { loggedIn: true, live: { facebook: { status: 'not_configured' } } }).label,
  'Lewat Buffer',
);
assert.equal(
  integrationStatus(sync, 'tiktok', { loggedIn: true, live: { tiktok: { status: 'not_configured' } } }).label,
  'Belum terhubung',
);

// Token tersimpan tidak menutupi error/reconnect bacaan terakhir:
// status jujur sesuai semantik integrationStatus saat ini.
assert.equal(
  integrationStatus(sync, 'facebook', {
    loggedIn: true,
    live: { facebook: { status: 'error' }, facebookConnected: true },
  }).label,
  'Gagal dibaca',
);
assert.equal(
  integrationStatus(sync, 'facebook', {
    loggedIn: true,
    live: { facebook: { status: 'reconnect' }, facebookConnected: true },
  }).label,
  'Perlu hubungkan ulang',
);

// Buffer gagal sinkronisasi dan integrasi tanpa sumber nyata.
assert.equal(
  integrationStatus({ sources: { buffer: { status: 'error' } } }, 'buffer', {}).label,
  'Gagal sinkronisasi',
);
assert.equal(integrationStatus(sync, 'external-ai', { loggedIn: true }), null);

console.log('test-integration-status: semua lolos');
