import assert from 'node:assert/strict';
import test from 'node:test';
import { createLiveChannelStore } from './liveChannel.js';

const configA = { url: 'https://worker.example', token: 'token-a', expiresAt: '2999-01-01T00:00:00Z' };
const configB = { url: 'https://worker.example', token: 'token-b', expiresAt: '2999-01-01T00:00:00Z' };
const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function deferred() {
  let resolve; let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

test('refresh satu tempat terlihat semua pelanggan, fetch bersamaan digabung', async () => {
  let calls = 0;
  const store = createLiveChannelStore({
    fetchLive: async () => { calls += 1; return { fetchedAt: 'x', youtube: { status: 'ok' } }; },
    fetchQueue: async () => ({ connected: true, scheduled: [] }),
    fetchSynced: async () => ({ channels: [], posts: [] }),
  });
  store.setConfig(configA);
  const seen = [];
  store.subscribe(() => seen.push(store.getState().live));
  await Promise.all([store.refreshLive(), store.refreshLive(), store.ensureLoaded({ queue: false })]);
  assert.equal(calls, 1);
  assert.equal(store.getState().live.youtube.status, 'ok');
  assert.ok(seen.some((live) => live?.youtube?.status === 'ok'));
});

test('force saat fetch biasa berjalan diantrekan, bukan hilang', async () => {
  const first = deferred();
  let calls = 0;
  const store = createLiveChannelStore({
    fetchLive: async (config, { force }) => {
      calls += 1;
      if (!force) return first.promise;
      return { fetchedAt: 'force' };
    },
    fetchQueue: async () => null,
    fetchSynced: async () => null,
  });
  store.setConfig(configA);
  const plain = store.refreshLive();
  const forced = store.refreshLive({ force: true });
  first.resolve({ fetchedAt: 'plain' });
  await plain;
  const result = await forced;
  assert.equal(calls, 2);
  assert.equal(result.data.fetchedAt, 'force');
  assert.equal(store.getState().live.fetchedAt, 'force');
});

test('ensureLoaded memakai cache, lalu fetch lagi setelah lewat umur cache', async () => {
  let clock = 1_000_000;
  let calls = 0;
  const store = createLiveChannelStore({
    fetchLive: async () => { calls += 1; return { fetchedAt: clock }; },
    fetchQueue: async () => null,
    fetchSynced: async () => null,
    now: () => clock,
    maxAgeMs: 600_000,
  });
  store.setConfig(configA);
  await store.ensureLoaded({ queue: false });
  await store.ensureLoaded({ queue: false });
  assert.equal(calls, 1);
  clock += 600_001;
  await store.ensureLoaded({ queue: false });
  assert.equal(calls, 2);
});

test('ganti sesi mengosongkan data dan hasil fetch sesi lama dibuang', async () => {
  const slow = deferred();
  const store = createLiveChannelStore({
    fetchLive: async (config) => (config.token === 'token-a' ? slow.promise : { fetchedAt: 'b' }),
    fetchQueue: async () => ({ connected: true }),
    fetchSynced: async () => null,
  });
  store.setConfig(configA);
  const stale = store.refreshLive();
  store.setConfig(configB);
  assert.equal(store.getState().live, null);
  assert.equal(store.getState().queue, null);
  slow.resolve({ fetchedAt: 'a' });
  const result = await stale;
  assert.equal(result.skipped, true);
  await tick();
  assert.equal(store.getState().live, null);
  await store.refreshLive();
  assert.equal(store.getState().live.fetchedAt, 'b');
  store.setConfig({ url: configB.url });
  assert.equal(store.getState().ready, false);
  assert.equal(store.getState().live, null);
});

test('gagal refresh mempertahankan data terakhir dan satu pesan status', async () => {
  let fail = false;
  const store = createLiveChannelStore({
    fetchLive: async () => {
      if (fail) {
        const error = new Error('terlalu cepat');
        error.status = 429;
        error.retryAfterSeconds = 90;
        throw error;
      }
      return { fetchedAt: 'bagus' };
    },
    fetchQueue: async () => ({ connected: true, scheduled: [] }),
    fetchSynced: async () => ({ channels: [], posts: [] }),
  });
  store.setConfig(configA);
  await store.refreshAll();
  assert.match(store.getState().refreshMessage, /Data segar dimuat/);
  fail = true;
  await store.refreshAll();
  assert.equal(store.getState().live.fetchedAt, 'bagus');
  assert.match(store.getState().refreshMessage, /Sebagian data belum bisa dimuat/);
  assert.match(store.getState().refreshMessage, /90 detik/);
  assert.equal(store.getState().queueMessage, '');
});

test('refreshAll tanpa login hanya memuat sinkronisasi', async () => {
  let liveCalls = 0;
  const store = createLiveChannelStore({
    fetchLive: async () => { liveCalls += 1; return {}; },
    fetchQueue: async () => { liveCalls += 1; return {}; },
    fetchSynced: async () => ({ channels: [], posts: [], generatedAt: 'x' }),
  });
  await store.refreshAll();
  assert.equal(liveCalls, 0);
  assert.equal(store.getState().channelData.generatedAt, 'x');
  assert.match(store.getState().refreshMessage, /sinkronisasi/);
});
