/**
 * Data channel langsung dari backend Cloudflare (YouTube, TikTok, Facebook).
 * Backend memegang kredensial dan cache 10 menit; frontend hanya memakai
 * token sesi login dashboard. Buffer tetap dari sinkronisasi 4 jam.
 */
import { useSyncExternalStore } from 'react';
import { backendReady } from './taskBridge.js';
import { fetchChannelData } from './channelData.js';

async function liveFetch(config, path, options = {}) {
  const response = await fetch(`${config.url.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.token}`,
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.message || `Backend menolak (${response.status})`);
    error.status = response.status;
    error.retryAfterSeconds = data?.retryAfterSeconds;
    throw error;
  }
  return data;
}

export async function fetchLiveChannel(config, { force = false } = {}) {
  if (!backendReady(config)) return null;
  return liveFetch(config, `/channel-live${force ? '?force=1' : ''}`);
}

export async function connectTikTok(config, code) {
  return liveFetch(config, '/tiktok/connect', {
    method: 'POST',
    body: JSON.stringify({ code: code.trim() }),
  });
}

export async function connectFacebook(config, code) {
  return liveFetch(config, '/facebook/connect', {
    method: 'POST',
    body: JSON.stringify({ code: code.trim() }),
  });
}

export async function connectYouTube(config, code) {
  return liveFetch(config, '/youtube/connect', {
    method: 'POST',
    body: JSON.stringify({ code: code.trim() }),
  });
}

/** Antrean terjadwal YouTube Studio; hanya terbaca dengan sesi login. */
export async function fetchYouTubeQueue(config, { force = false } = {}) {
  if (!backendReady(config)) return null;
  return liveFetch(config, `/youtube-queue${force ? '?force=1' : ''}`);
}

function upsertChannel(channels, platform, patch) {
  const index = channels.findIndex((channel) => channel.platform === platform && channel.source !== 'buffer');
  const fallback = channels.findIndex((channel) => channel.platform === platform);
  const target = index >= 0 ? index : fallback;
  if (target >= 0) {
    channels[target] = { ...channels[target], ...patch, live: true };
  } else {
    channels.push({ id: platform, platform, source: 'live', scheduledCount: 0, ...patch, live: true });
  }
}

function mergeVideos(posts, platform, videos) {
  const byKey = new Map(posts.map((post) => [`${post.platform}:${post.url || post.id}`, post]));
  for (const video of videos || []) {
    const key = `${platform}:${video.url || video.id}`;
    const existing = byKey.get(key);
    byKey.set(key, {
      ...(existing || {}),
      id: existing?.id || `live-${platform}-${video.id}`,
      platform,
      source: 'live',
      status: 'sent',
      title: video.title || existing?.title || 'Tanpa judul',
      url: video.url || existing?.url || null,
      publishedAt: video.publishedAt || existing?.publishedAt || null,
      metrics: {
        ...(existing?.metrics || {}),
        ...(video.views != null ? { views: video.views } : {}),
        ...(video.likes != null ? { likes: video.likes } : {}),
        ...(video.comments != null ? { comments: video.comments } : {}),
        ...(video.shares != null ? { shares: video.shares } : {}),
      },
      metricsUpdatedAt: null,
    });
  }
  return [...byKey.values()];
}

/** Gabungkan data langsung menimpa angka sinkronisasi 4 jam, tanpa mengubah aslinya. */
export function mergeLiveChannelData(channelData, live) {
  if (!channelData || !live) return channelData;
  const channels = [...(channelData.channels || [])];
  let posts = [...(channelData.posts || [])];
  if (live.youtube?.status === 'ok') {
    upsertChannel(channels, 'youtube', {
      name: live.youtube.name,
      followers: live.youtube.subscriberCount,
      postCount: live.youtube.videoCount,
    });
    posts = mergeVideos(posts, 'youtube', live.youtube.videos);
  }
  if (['ok', 'partial'].includes(live.facebook?.status)) {
    upsertChannel(channels, 'facebook', {
      name: live.facebook.name,
      followers: live.facebook.followerCount,
    });
    posts = mergeVideos(posts, 'facebook', live.facebook.videos);
  }
  if (live.tiktok?.status === 'ok') {
    upsertChannel(channels, 'tiktok', {
      name: live.tiktok.name,
      followers: live.tiktok.followerCount,
      postCount: live.tiktok.videoCount,
    });
    posts = mergeVideos(posts, 'tiktok', live.tiktok.videos);
  }
  return {
    ...channelData,
    channels,
    posts,
    live: {
      fetchedAt: live.fetchedAt,
      cached: live.cached,
      tiktokConnected: live.tiktokConnected,
      facebookConnected: live.facebookConnected,
      facebookStatus: live.facebook?.status,
      facebookMessage: live.facebook?.message,
      facebookWarnings: live.facebook?.warnings || [],
      youtubeStatus: live.youtube?.status,
      tiktokStatus: live.tiktok?.status,
      youtubeMessage: live.youtube?.message,
      tiktokMessage: live.tiktok?.message,
    },
  };
}

/** Jadwal kerja Kuro (cek pra/pasca tayang dll); hanya terbaca dengan sesi login. */
export async function fetchWorkSchedules(config) {
  if (!backendReady(config)) return null;
  return liveFetch(config, '/schedules');
}

/**
 * Store bersama data channel untuk Evaluasi, Data, dan Jadwal.
 *
 * Sebelumnya Evaluasi membaca state live milik App sedangkan menu
 * Data memuat salinannya sendiri, jadi refresh di satu tempat tidak
 * memperbarui tempat lain dan tombol "Muat data segar" yang sama
 * muncul dobel di accordion TikTok dan Facebook dengan pesan status
 * di dua tempat. Sekarang satu store memegang data sinkronisasi,
 * data langsung, dan antrean YouTube; semua permukaan berlangganan
 * snapshot yang sama, satu aksi refresh memperbarui semuanya, dan
 * pesan status refresh hanya ada satu (refreshMessage).
 *
 * Sifat store:
 * - Permintaan bersamaan untuk sumber yang sama digabung jadi satu
 *   fetch; permintaan force yang datang saat fetch biasa berjalan
 *   diantrekan sesudahnya, bukan hilang.
 * - ensureLoaded memakai cache frontend (maks 10 menit, sejalan
 *   cache backend) sehingga membuka modal lain tidak fetch ulang;
 *   tidak ada polling baru, jadi tab tersembunyi tetap hemat.
 * - Ganti sesi login mengosongkan data langsung/antrean, dan hasil
 *   fetch sesi lama yang selesai belakangan dibuang.
 * - Gagal refresh mempertahankan data terakhir yang bagus.
 */
const LIVE_MAX_AGE_MS = 10 * 60 * 1000;
const LIVE_RETRY_MS = 60 * 1000;

function refreshErrorMessage(resource, error) {
  if (error?.status === 429) {
    const wait = error.retryAfterSeconds || 120;
    return resource === 'queue'
      ? `Antrean YouTube baru saja dimuat. Coba lagi dalam ${wait} detik.`
      : `Data segar baru saja dimuat. Coba lagi dalam ${wait} detik.`;
  }
  if (resource === 'queue') return 'Antrean YouTube belum bisa dibaca. Worker mungkin belum diperbarui.';
  if (resource === 'live') return 'Data langsung belum bisa dimuat. Menampilkan data terakhir yang terbaca.';
  return error?.message || 'Data sinkronisasi belum bisa dimuat.';
}

export function createLiveChannelStore({
  fetchLive = fetchLiveChannel,
  fetchQueue = fetchYouTubeQueue,
  fetchSynced = fetchChannelData,
  now = () => Date.now(),
  maxAgeMs = LIVE_MAX_AGE_MS,
  retryMs = LIVE_RETRY_MS,
} = {}) {
  const fetchers = { live: fetchLive, queue: fetchQueue, synced: fetchSynced };
  const needsConfig = { live: true, queue: true, synced: false };
  let config = null;
  let configKey = '';
  let state = {
    ready: false,
    channelData: null,
    syncedStatus: 'idle',
    live: null,
    liveStatus: 'idle',
    queue: null,
    queueStatus: 'idle',
    queueMessage: '',
    refreshMessage: '',
    refreshing: { live: false, queue: false, synced: false },
    lastFetchedAt: { live: null, queue: null, synced: null },
    lastAttemptAt: { live: null, queue: null, synced: null },
  };
  const listeners = new Set();
  const flights = { live: null, queue: null, synced: null };

  function emit(patch) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }
  function patchResource(resource, patch) {
    emit({
      ...patch,
      refreshing: { ...state.refreshing, ...(patch.refreshing || {}) },
      lastFetchedAt: { ...state.lastFetchedAt, ...(patch.lastFetchedAt || {}) },
      lastAttemptAt: { ...state.lastAttemptAt, ...(patch.lastAttemptAt || {}) },
    });
  }

  function setConfig(nextConfig) {
    const nextKey = backendReady(nextConfig)
      ? `${nextConfig.url}|${nextConfig.token}`
      : '';
    config = nextConfig;
    if (nextKey === configKey) return;
    configKey = nextKey;
    flights.live = null;
    flights.queue = null;
    emit({
      ready: Boolean(nextKey),
      live: null,
      liveStatus: 'idle',
      queue: null,
      queueStatus: 'idle',
      queueMessage: '',
      refreshMessage: '',
      refreshing: { ...state.refreshing, live: false, queue: false },
      lastFetchedAt: { ...state.lastFetchedAt, live: null, queue: null },
      lastAttemptAt: { ...state.lastAttemptAt, live: null, queue: null },
    });
  }

  async function runFetch(resource, { force, announce, announceOnError, successMessage }) {
    const flightKey = needsConfig[resource] ? configKey : 'synced';
    const flightConfig = config;
    patchResource(resource, {
      refreshing: { [resource]: true },
      lastAttemptAt: { [resource]: now() },
    });
    try {
      const data = needsConfig[resource]
        ? await fetchers[resource](flightConfig, { force })
        : await fetchers[resource]();
      if (needsConfig[resource] && flightKey !== configKey) {
        return { ok: false, skipped: true };
      }
      const patch = {
        refreshing: { [resource]: false },
        lastFetchedAt: { [resource]: now() },
      };
      if (resource === 'live') Object.assign(patch, { live: data, liveStatus: 'ready' });
      if (resource === 'queue') Object.assign(patch, { queue: data, queueStatus: 'ready', queueMessage: '' });
      if (resource === 'synced') Object.assign(patch, { channelData: data, syncedStatus: 'ready' });
      if (announce && successMessage) patch.refreshMessage = successMessage;
      else if (!announce && state.refreshMessage) patch.refreshMessage = '';
      patchResource(resource, patch);
      return { ok: true, data };
    } catch (error) {
      if (needsConfig[resource] && flightKey !== configKey) {
        return { ok: false, skipped: true };
      }
      const message = refreshErrorMessage(resource, error);
      const patch = { refreshing: { [resource]: false } };
      if (resource === 'live') patch.liveStatus = state.live ? 'ready' : 'error';
      if (resource === 'queue') {
        patch.queueStatus = state.queue ? 'ready' : 'error';
        // Pesan antrean hanya untuk permukaan antrean (Jadwal);
        // refresh bersama mengumumkan lewat refreshMessage saja,
        // supaya Evaluasi tidak menampilkan pesan yang sama dobel.
        if (!announce) patch.queueMessage = message;
      }
      if (resource === 'synced') {
        patch.syncedStatus = state.channelData ? 'ready' : 'error';
        if (!state.channelData) {
          patch.channelData = {
            status: 'error', generatedAt: null, sources: {}, channels: [], posts: [], message,
          };
        }
      }
      if (announce || announceOnError) patch.refreshMessage = message;
      patchResource(resource, patch);
      return { ok: false, error, message };
    }
  }

  function refresh(resource, { force = false, announce = false, announceOnError = false, successMessage = '' } = {}) {
    if (needsConfig[resource] && !configKey) {
      return Promise.resolve({ ok: false, skipped: true });
    }
    const flight = flights[resource];
    if (flight) {
      if (force && !flight.force) {
        // Force tidak boleh hilang tertelan fetch biasa yang sedang
        // berjalan; antrekan tepat sesudahnya.
        return flight.promise.then(() => refresh(resource, { force, announce, announceOnError, successMessage }));
      }
      return flight.promise;
    }
    const promise = runFetch(resource, { force, announce, announceOnError, successMessage })
      .finally(() => {
        if (flights[resource]?.promise === promise) flights[resource] = null;
      });
    flights[resource] = { promise, force };
    return promise;
  }

  function isFresh(resource) {
    const status = state[`${resource}Status`];
    const fetchedAt = state.lastFetchedAt[resource];
    if (status === 'ready' && fetchedAt != null) return now() - fetchedAt < maxAgeMs;
    const attemptedAt = state.lastAttemptAt[resource];
    if (status === 'error' && attemptedAt != null) return now() - attemptedAt < retryMs;
    return false;
  }

  /** Muat hanya yang belum ada / sudah lewat cache; tanpa polling. */
  function ensureLoaded({ live = true, queue = true, synced = false, announceOnError = false } = {}) {
    const jobs = [];
    if (synced && !isFresh('synced')) jobs.push(refresh('synced', { announceOnError }));
    if (live && !isFresh('live')) jobs.push(refresh('live', { announceOnError }));
    if (queue && !isFresh('queue')) jobs.push(refresh('queue', {}));
    return Promise.all(jobs);
  }

  /**
   * Satu aksi refresh bersama untuk Evaluasi dan Data: data
   * sinkronisasi + data langsung + antrean YouTube, satu pesan.
   * Tanpa login hanya sinkronisasi yang dimuat ulang.
   */
  async function refreshAll({ force = true } = {}) {
    const jobs = [refresh('synced', { force, announce: true })];
    if (configKey) {
      jobs.push(refresh('live', { force, announce: true }));
      jobs.push(refresh('queue', { force, announce: true }));
    }
    const results = await Promise.all(jobs);
    const failures = results.filter((result) => !result.ok && !result.skipped);
    if (!failures.length) {
      emit({
        refreshMessage: configKey
          ? 'Data segar dimuat dari YouTube, TikTok, dan Facebook. Antrean YouTube Studio ikut diperbarui.'
          : 'Data sinkronisasi dimuat ulang.',
      });
    } else if (failures.length < results.length) {
      emit({ refreshMessage: `Sebagian data belum bisa dimuat. ${failures.map((f) => f.message).join(' ')}` });
    }
    // Semua gagal: pesan sumber pertama sudah terpasang runFetch.
    return results;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setConfig,
    refreshLive: (options) => refresh('live', options),
    refreshQueue: (options) => refresh('queue', options),
    refreshSynced: (options) => refresh('synced', options),
    ensureLoaded,
    refreshAll,
  };
}

/** Store tunggal aplikasi; Evaluasi, Data, dan Jadwal membaca ini. */
export const liveChannelStore = createLiveChannelStore();

export function useLiveChannelStore() {
  return useSyncExternalStore(
    liveChannelStore.subscribe,
    liveChannelStore.getState,
    liveChannelStore.getState,
  );
}
