#!/usr/bin/env node
/**
 * Sinkronisasi data channel Tahukah Pikiran untuk dashboard statis.
 *
 * Jalankan hanya di backend/GitHub Actions. Semua kredensial dibaca dari
 * environment/secret dan tidak pernah ditulis ke channel-data.json.
 *
 * Sumber yang didukung:
 * - Buffer GraphQL: channel, antrean, draft, posting terkirim, error, metrik.
 * - YouTube Data API: channel dan video publik, termasuk upload manual Studio.
 * - TikTok Display API: profil dan video publik akun yang memberi izin.
 * - Facebook Graph API: Page, Reels, follower, dan video insights.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { loadTikTokRefreshToken, saveTikTokRefreshToken } from './tiktok-token-store.mjs';

const env = process.env;
const now = new Date();
const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

function cleanError(error) {
  let message = error?.message || String(error);
  for (const value of Object.values(env)) {
    if (value && value.length >= 12) message = message.split(value).join('[secret]');
  }
  return message.slice(0, 500);
}

function titleFromText(text, fallback = 'Tanpa judul') {
  const first = String(text || '').split('\n').map((line) => line.trim()).find(Boolean);
  return (first || fallback).slice(0, 180);
}

function metricMap(metrics = []) {
  return Object.fromEntries((metrics || []).map((metric) => [metric.type, Number(metric.value || 0)]));
}

function normalizeMetrics(metrics = {}) {
  return {
    views: Number(metrics.views ?? metrics.impressions ?? metrics.reach ?? 0),
    likes: Number(metrics.likes ?? metrics.reactions ?? 0),
    reactions: Number(metrics.reactions ?? metrics.likes ?? 0),
    comments: Number(metrics.comments ?? 0),
    shares: Number(metrics.shares ?? metrics.reposts ?? 0),
    saves: Number(metrics.saves ?? 0),
    raw: metrics,
  };
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { Accept: 'application/json', ...(options.headers || {}) },
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text.slice(0, 300) }; }
  if (!response.ok) {
    const detail = data?.error?.message || data?.message || data?.raw || response.statusText;
    throw new Error(`${response.status} ${detail}`);
  }
  return data;
}

async function bufferGraphql(query, variables = {}) {
  const data = await fetchJson('https://api.buffer.com', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.BUFFER_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (data.errors?.length) throw new Error(data.errors.map((error) => error.message).join('; '));
  return data.data;
}

async function fetchBuffer() {
  if (!env.BUFFER_API_KEY) return { status: 'not_configured', channels: [], posts: [] };

  const account = await bufferGraphql(`query { account { organizations { id name } } }`);
  const organizations = account.account?.organizations ?? [];
  const organization = organizations.find((item) => item.id === env.BUFFER_ORGANIZATION_ID) ?? organizations[0];
  if (!organization) throw new Error('Organisasi Buffer tidak ditemukan.');

  const channelData = await bufferGraphql(
    `query GetChannels($organizationId: OrganizationId!) {
      channels(input: { organizationId: $organizationId }) {
        id name service serviceId externalLink timezone
      }
    }`,
    { organizationId: organization.id },
  );
  const bufferChannels = (channelData.channels ?? []).filter((channel) =>
    ['youtube', 'tiktok', 'facebook'].includes(String(channel.service).toLowerCase()));

  const postsByStatus = [];
  for (const status of ['scheduled', 'draft', 'sent']) {
    const data = await bufferGraphql(
      `query GetPosts($organizationId: OrganizationId!, $status: [PostStatus!]) {
        posts(first: 50, input: {
          organizationId: $organizationId
          filter: { status: $status }
          sort: [{ field: dueAt, direction: ${status === 'sent' ? 'desc' : 'asc'} }]
        }) {
          edges { node {
            id text status dueAt sentAt createdAt channelId channelService externalLink
            metrics { type name value unit }
            metricsUpdatedAt
            error { message }
          } }
        }
      }`,
      { organizationId: organization.id, status: [status] },
    );
    postsByStatus.push(...(data.posts?.edges ?? []).map((edge) => edge.node));
  }

  const channels = [];
  for (const channel of bufferChannels) {
    const platform = String(channel.service).toLowerCase();
    let metrics30d = null;
    let error = null;
    try {
      const aggregate = await bufferGraphql(
        `query Aggregate($input: AggregatedPostMetricsInput!) {
          aggregatedPostMetrics(input: $input) {
            metrics { type name value unit }
            metricsUpdatedAt
          }
        }`,
        {
          input: {
            organizationId: organization.id,
            startDateTime: thirtyDaysAgo.toISOString(),
            endDateTime: now.toISOString(),
            channelIds: [channel.id],
          },
        },
      );
      metrics30d = normalizeMetrics(metricMap(aggregate.aggregatedPostMetrics?.metrics));
      metrics30d.postCount = Number(metricMap(aggregate.aggregatedPostMetrics?.metrics).postCount || 0);
      metrics30d.updatedAt = aggregate.aggregatedPostMetrics?.metricsUpdatedAt ?? null;
    } catch (caught) {
      error = cleanError(caught);
    }
    channels.push({
      id: channel.id,
      platform,
      name: channel.name,
      source: 'buffer',
      url: channel.externalLink || null,
      followers: null,
      postCount: metrics30d?.postCount ?? null,
      scheduledCount: postsByStatus.filter((post) => post.channelId === channel.id && post.status === 'scheduled').length,
      metrics30d,
      error,
    });
  }

  const channelPlatform = new Map(bufferChannels.map((channel) => [channel.id, String(channel.service).toLowerCase()]));
  const posts = postsByStatus
    .filter((post) => channelPlatform.has(post.channelId))
    .map((post) => ({
      id: post.id,
      platform: channelPlatform.get(post.channelId),
      source: 'buffer',
      title: titleFromText(post.text),
      status: post.status,
      dueAt: post.dueAt ?? null,
      publishedAt: post.sentAt ?? null,
      url: post.externalLink || null,
      metrics: normalizeMetrics(metricMap(post.metrics)),
      metricsUpdatedAt: post.metricsUpdatedAt ?? null,
      error: post.error?.message ?? null,
    }));

  return { status: 'connected', organization: organization.name, channels, posts };
}

async function youtubeAccessToken() {
  if (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET || !env.YOUTUBE_REFRESH_TOKEN) return null;
  const data = await fetchJson('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      refresh_token: env.YOUTUBE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  });
  return data.access_token;
}

async function fetchYouTube() {
  const accessToken = await youtubeAccessToken();
  if (!accessToken && !env.YOUTUBE_API_KEY) return { status: 'not_configured', channels: [], posts: [] };

  const headers = accessToken ? { Authorization: `Bearer ${accessToken}` } : {};
  const auth = accessToken ? '' : `&key=${encodeURIComponent(env.YOUTUBE_API_KEY)}`;
  const handle = env.YOUTUBE_HANDLE || '@tahukahpikiran';
  const channelUrl = accessToken && !env.YOUTUBE_CHANNEL_ID
    ? `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true${auth}`
    : `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&${env.YOUTUBE_CHANNEL_ID ? `id=${encodeURIComponent(env.YOUTUBE_CHANNEL_ID)}` : `forHandle=${encodeURIComponent(handle)}`}${auth}`;
  const channelResponse = await fetchJson(channelUrl, { headers });
  const channel = channelResponse.items?.[0];
  if (!channel) throw new Error('Channel YouTube tidak ditemukan.');

  const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
  let posts = [];
  if (uploads) {
    const playlist = await fetchJson(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(uploads)}&maxResults=50${auth}`,
      { headers },
    );
    const ids = (playlist.items ?? []).map((item) => item.contentDetails?.videoId).filter(Boolean);
    if (ids.length) {
      const videos = await fetchJson(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,status&id=${ids.join(',')}${auth}`,
        { headers },
      );
      posts = (videos.items ?? []).map((video) => ({
        id: video.id,
        platform: 'youtube',
        source: 'youtube',
        title: video.snippet?.title || 'Tanpa judul',
        status: video.status?.privacyStatus === 'public' ? 'published' : video.status?.privacyStatus || 'unknown',
        dueAt: null,
        publishedAt: video.snippet?.publishedAt ?? null,
        url: `https://www.youtube.com/watch?v=${video.id}`,
        metrics: normalizeMetrics({
          views: Number(video.statistics?.viewCount || 0),
          likes: Number(video.statistics?.likeCount || 0),
          comments: Number(video.statistics?.commentCount || 0),
        }),
        metricsUpdatedAt: now.toISOString(),
        error: null,
      }));
    }
  }

  const recent = posts.filter((post) => new Date(post.publishedAt) >= thirtyDaysAgo);
  return {
    status: 'connected',
    channels: [{
      id: channel.id,
      platform: 'youtube',
      name: channel.snippet?.title || 'Tahukah Pikiran',
      source: 'youtube',
      url: `https://www.youtube.com/${handle}`,
      followers: channel.statistics?.hiddenSubscriberCount ? null : Number(channel.statistics?.subscriberCount || 0),
      postCount: Number(channel.statistics?.videoCount || 0),
      scheduledCount: 0,
      metrics30d: {
        ...normalizeMetrics({
          views: recent.reduce((sum, post) => sum + post.metrics.views, 0),
          likes: recent.reduce((sum, post) => sum + post.metrics.likes, 0),
          comments: recent.reduce((sum, post) => sum + post.metrics.comments, 0),
        }),
        postCount: recent.length,
        updatedAt: now.toISOString(),
      },
      error: null,
    }],
    posts,
  };
}

async function tiktokAccessToken() {
  if (env.TIKTOK_ACCESS_TOKEN) return env.TIKTOK_ACCESS_TOKEN;
  const refreshToken = await loadTikTokRefreshToken();
  if (!env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET || !refreshToken) return null;
  const data = await fetchJson('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: env.TIKTOK_CLIENT_KEY,
      client_secret: env.TIKTOK_CLIENT_SECRET,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });
  if (data.refresh_token && data.refresh_token !== refreshToken) {
    await saveTikTokRefreshToken(data.refresh_token);
  }
  return data.access_token;
}

async function fetchTikTok() {
  const accessToken = await tiktokAccessToken();
  if (!accessToken) return { status: 'not_configured', channels: [], posts: [] };
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  const profile = await fetchJson(
    'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username,follower_count,following_count,likes_count,video_count,profile_deep_link',
    { headers },
  );
  const user = profile.data?.user ?? {};
  const videos = await fetchJson(
    'https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,create_time,share_url,view_count,like_count,comment_count,share_count,duration',
    { method: 'POST', headers, body: JSON.stringify({ max_count: 20 }) },
  );
  const posts = (videos.data?.videos ?? []).map((video) => ({
    id: video.id,
    platform: 'tiktok',
    source: 'tiktok',
    title: video.title || titleFromText(video.video_description),
    status: 'published',
    dueAt: null,
    publishedAt: video.create_time ? new Date(video.create_time * 1000).toISOString() : null,
    url: video.share_url || null,
    metrics: normalizeMetrics({
      views: Number(video.view_count || 0),
      likes: Number(video.like_count || 0),
      comments: Number(video.comment_count || 0),
      shares: Number(video.share_count || 0),
    }),
    metricsUpdatedAt: now.toISOString(),
    error: null,
  }));
  const recent = posts.filter((post) => new Date(post.publishedAt) >= thirtyDaysAgo);
  return {
    status: 'connected',
    channels: [{
      id: user.open_id || 'tiktok',
      platform: 'tiktok',
      name: user.display_name || user.username || 'Tahukah Pikiran',
      source: 'tiktok',
      url: user.profile_deep_link || 'https://www.tiktok.com/@tahukahpikiran',
      followers: user.follower_count == null ? null : Number(user.follower_count),
      postCount: user.video_count == null ? posts.length : Number(user.video_count),
      scheduledCount: 0,
      metrics30d: {
        ...normalizeMetrics({
          views: recent.reduce((sum, post) => sum + post.metrics.views, 0),
          likes: recent.reduce((sum, post) => sum + post.metrics.likes, 0),
          comments: recent.reduce((sum, post) => sum + post.metrics.comments, 0),
          shares: recent.reduce((sum, post) => sum + post.metrics.shares, 0),
        }),
        postCount: recent.length,
        updatedAt: now.toISOString(),
      },
      error: null,
    }],
    posts,
  };
}

async function fetchFacebook() {
  if (!env.FACEBOOK_PAGE_ID || !env.FACEBOOK_PAGE_ACCESS_TOKEN) {
    return { status: 'not_configured', channels: [], posts: [] };
  }
  const version = env.FACEBOOK_GRAPH_VERSION || 'v24.0';
  const base = `https://graph.facebook.com/${version}`;
  const token = encodeURIComponent(env.FACEBOOK_PAGE_ACCESS_TOKEN);
  const page = await fetchJson(
    `${base}/${encodeURIComponent(env.FACEBOOK_PAGE_ID)}?fields=id,name,link,followers_count,fan_count&access_token=${token}`,
  );
  const reels = await fetchJson(
    `${base}/${encodeURIComponent(env.FACEBOOK_PAGE_ID)}/video_reels?fields=id,title,description,created_time,permalink_url,length,views,reactions.summary(true),comments.summary(true),shares&limit=50&access_token=${token}`,
  );

  const posts = [];
  for (const reel of reels.data ?? []) {
    let insights = {};
    try {
      const response = await fetchJson(
        `${base}/${encodeURIComponent(reel.id)}/video_insights?metric=blue_reels_play_count,fb_reels_total_plays,post_video_avg_time_watched,post_video_view_time&access_token=${token}`,
      );
      insights = Object.fromEntries((response.data ?? []).map((item) => [item.name, item.values?.[0]?.value ?? 0]));
    } catch {
      insights = {};
    }
    posts.push({
      id: reel.id,
      platform: 'facebook',
      source: 'facebook',
      title: reel.title || titleFromText(reel.description),
      status: 'published',
      dueAt: null,
      publishedAt: reel.created_time ?? null,
      url: reel.permalink_url || null,
      metrics: normalizeMetrics({
        views: Number(insights.fb_reels_total_plays ?? insights.blue_reels_play_count ?? reel.views ?? 0),
        reactions: Number(reel.reactions?.summary?.total_count || 0),
        comments: Number(reel.comments?.summary?.total_count || 0),
        shares: Number(reel.shares?.count || 0),
        averageTimeWatchedMs: Number(insights.post_video_avg_time_watched || 0),
        viewTimeMs: Number(insights.post_video_view_time || 0),
      }),
      metricsUpdatedAt: now.toISOString(),
      error: null,
    });
  }

  const recent = posts.filter((post) => new Date(post.publishedAt) >= thirtyDaysAgo);
  return {
    status: 'connected',
    channels: [{
      id: page.id,
      platform: 'facebook',
      name: page.name || 'Tahukah Pikiran',
      source: 'facebook',
      url: page.link || null,
      followers: Number(page.followers_count ?? page.fan_count ?? 0),
      postCount: posts.length,
      scheduledCount: 0,
      metrics30d: {
        ...normalizeMetrics({
          views: recent.reduce((sum, post) => sum + post.metrics.views, 0),
          reactions: recent.reduce((sum, post) => sum + post.metrics.reactions, 0),
          comments: recent.reduce((sum, post) => sum + post.metrics.comments, 0),
          shares: recent.reduce((sum, post) => sum + post.metrics.shares, 0),
        }),
        postCount: recent.length,
        updatedAt: now.toISOString(),
      },
      error: null,
    }],
    posts,
  };
}

function postKey(post) {
  const title = String(post.title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 90);
  const date = String(post.publishedAt || post.dueAt || '').slice(0, 10);
  return `${post.platform}|${title}|${date}`;
}

function mergeResults(results) {
  const channels = [];
  const channelIndex = new Map();
  for (const result of results) {
    for (const channel of result.channels ?? []) {
      const existing = channelIndex.get(channel.platform);
      if (!existing) {
        channelIndex.set(channel.platform, channel);
        channels.push(channel);
        continue;
      }
      // API langsung menang untuk follower/postCount; Buffer menang untuk antrean.
      existing.followers = existing.followers ?? channel.followers;
      if (channel.source !== 'buffer') {
        existing.id = channel.id;
        existing.name = channel.name;
        existing.url = channel.url || existing.url;
        existing.postCount = channel.postCount ?? existing.postCount;
        existing.metrics30d = channel.metrics30d || existing.metrics30d;
        existing.source = `${existing.source}+${channel.source}`;
      }
      existing.scheduledCount = Math.max(existing.scheduledCount || 0, channel.scheduledCount || 0);
      existing.error = existing.error || channel.error;
    }
  }

  const posts = new Map();
  for (const result of results) {
    for (const post of result.posts ?? []) {
      const key = ['scheduled', 'draft'].includes(post.status) ? `${post.source}|${post.id}` : postKey(post);
      const existing = posts.get(key);
      if (!existing || (existing.source === 'buffer' && post.source !== 'buffer')) posts.set(key, post);
    }
  }

  return {
    channels: channels.sort((a, b) => a.platform.localeCompare(b.platform)),
    posts: [...posts.values()].sort((a, b) =>
      new Date(b.publishedAt || b.dueAt || 0) - new Date(a.publishedAt || a.dueAt || 0)),
  };
}

async function runSource(name, fn) {
  try {
    const result = await fn();
    return { name, ...result, fetchedAt: result.status === 'connected' ? now.toISOString() : null };
  } catch (error) {
    return { name, status: 'error', fetchedAt: null, error: cleanError(error), channels: [], posts: [] };
  }
}

async function main() {
  const credentialPresence = Object.fromEntries(
    ['BUFFER_API_KEY', 'YOUTUBE_API_KEY', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REFRESH_TOKEN', 'TIKTOK_TOKEN_ENCRYPTION_KEY']
      .map((name) => [name, Boolean(env[name]?.trim())]),
  );
  console.log(`credentials present: ${JSON.stringify(credentialPresence)}`);
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const out = resolve(outIndex >= 0 ? args[outIndex + 1] : 'public/channel-data.json');
  const results = await Promise.all([
    runSource('buffer', fetchBuffer),
    runSource('youtube', fetchYouTube),
    runSource('tiktok', fetchTikTok),
    runSource('facebook', fetchFacebook),
  ]);
  const sources = Object.fromEntries(results.map(({ name, status, fetchedAt, error, organization }) => [
    name,
    { status, fetchedAt, ...(error ? { error } : {}), ...(organization ? { organization } : {}) },
  ]));
  const merged = mergeResults(results);
  const connected = results.filter((result) => result.status === 'connected').length;
  const configured = results.filter((result) => result.status !== 'not_configured').length;
  const payload = {
    schemaVersion: 1,
    status: connected === results.length ? 'connected' : connected ? 'partial' : configured ? 'error' : 'not_configured',
    generatedAt: connected ? now.toISOString() : null,
    sources,
    ...merged,
  };

  if (args.includes('--dry-run')) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`channel-data: ${payload.status}, ${payload.channels.length} channel, ${payload.posts.length} posting -> ${out}`);
}

main().catch((error) => {
  console.error(cleanError(error));
  process.exitCode = 1;
});
