/**
 * Data channel langsung dari backend Cloudflare (YouTube, TikTok, Facebook).
 * Backend memegang kredensial dan cache 10 menit; frontend hanya memakai
 * token sesi login dashboard. Buffer tetap dari sinkronisasi 4 jam.
 */
import { backendReady } from './taskBridge.js';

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
