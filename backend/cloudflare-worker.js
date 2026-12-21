// Backend antrean tugas dashboard Tahukah Pikiran (Cloudflare Workers + KV).
// Bindings/secrets yang dibutuhkan:
//   KV namespace binding: TASKS_KV
//   Secret DASHBOARD_PASSPHRASE : kata sandi login dashboard (hanya untuk POST /login)
//   Secret KURO_TOKEN           : token khusus Kuro untuk mengubah status/hasil
//   Secret YOUTUBE_API_KEY      : YouTube Data API (data langsung, opsional)
//   Secret TIKTOK_CLIENT_KEY    : app TikTok for Developers (opsional)
//   Secret TIKTOK_CLIENT_SECRET : pasangan client key TikTok (opsional)
//   Secret YOUTUBE_CLIENT_ID    : OAuth client Google (antrean Studio, opsional)
//   Secret YOUTUBE_CLIENT_SECRET: pasangan client ID OAuth (opsional)
//   Secret FACEBOOK_APP_ID      : Meta app dashboard (opsional)
//   Secret FACEBOOK_APP_SECRET  : pasangan App ID Meta (opsional)
//   Var YOUTUBE_HANDLE          : opsional, bawaan @tahukahpikiran
//
// Data channel langsung: GET /channel-live (sesi dashboard) menarik YouTube,
// TikTok, dan Facebook Page saat diminta, cache KV 10 menit. Buffer tetap
// sinkron 4 jam
// lewat GitHub Actions karena kuota API-nya. Refresh token TikTok hanya
// dimiliki backend ini (KV 'tiktok-refresh') dan berotasi tiap dipakai;
// workflow GitHub tidak boleh memakai TikTok lagi.
//
// Facebook Page: POST /facebook/connect (sesi dashboard) menukar kode OAuth
// menjadi Page access token Page Tahukah Pikiran dan menyimpannya di KV
// privat 'facebook-page'. Izin hanya membaca (pages_show_list,
// pages_read_engagement, pages_read_user_content, read_insights); antrean
// posting Facebook tetap lewat Buffer.
//
// Antrean YouTube Studio: GET /youtube-queue (sesi dashboard) membaca video
// terjadwal/draft lewat OAuth youtube.readonly. Refresh token di KV
// 'youtube-refresh' (KV privat). Antrean tidak pernah masuk data publik.
//
// Jadwal kerja Kuro: GET /schedules (sesi dashboard) menampilkan jadwal
// kerja terjadwal (cek pra/pasca tayang dll) yang disinkronkan Kuro lewat
// PUT /schedules (KURO_TOKEN) dan diperbarui PATCH /schedules/:id.
//
// Papan produksi: GET /batches (sesi) menampilkan batch 5 hari dan tahapnya.
// Kuro menulis lewat PUT/PATCH /batches (KURO_TOKEN). Preview video final
// disimpan di KV 'preview:<key>' (PUT/DELETE KURO, GET sesi, maks 24MB,
// dihapus setelah batch terjadwal). Konfirmasi akhir video hanya sesi
// dashboard: POST /batches/:id/videos/:videoId/approve|revise.
//
// Papan produksi long-form: GET /longform (sesi) menampilkan episode dan
// tahapnya. Kuro menulis lewat PUT/PATCH /longform (KURO_TOKEN). Gerbang
// persetujuan gaya dan konfirmasi final hanya sesi dashboard:
// POST /longform/:id/gates/:stageKey/approve|revise. Lampiran tahap/bab
// memakai sistem attachments KV yang sama.
//
// Log proses live: GET /activity (sesi) menampilkan entri terbaru dulu
// dari KV privat 'activity-log' (maks 500 entri). Kuro menambah entri
// lewat POST /activity (KURO_TOKEN) setiap mulai/selesai tahap, bab,
// tugas, cek, dan penjadwalan. Keputusan user di gerbang long-form dan
// konfirmasi batch otomatis menambah entri dari Worker. Aksi Kuro di
// sini tidak menaikkan penanda wake-version.
//
// Adegan Google Flow semi-otomatis: daftar adegan kunci per episode di KV
// privat 'flow-scenes'. Kuro menulis daftar/prompt lewat PUT/PATCH
// /flow-scenes (KURO_TOKEN) dan membaca metadata + mengunduh klip lewat
// GET /kuro/flow-scenes. Sesi dashboard membaca GET /flow-scenes, mengunggah
// klip hasil generate manual di Google Flow (POST .../upload, MP4 maks
// 24MB, tersimpan sebagai attachment KV), dan memutuskan Setujui / Minta
// generate ulang per adegan. Upload dan keputusan user menaikkan
// wake-version dan menulis log proses. Kuro tidak bisa menyetujui adegan
// sendiri: status disetujui hanya dari sesi dashboard, dan sinkronisasi
// Kuro mempertahankan status, klip, dan riwayat keputusan yang sudah ada.
// Flow tidak punya API resmi; tidak ada wrapper cookie/otomatisasi login.
//
// Perintah serba cloud: sesi dashboard dapat memerintahkan Kuro generate
// adegan tertentu (POST .../generate-cloud) atau batch prioritas 1-5
// (POST /flow-scenes/:episodeId/generate-cloud-priority). Perintah hanya
// mencatat persetujuan pemakaian kredit user (estimasi Veo 3.1 Lite
// 8 detik = 10 kredit, maks 50 kredit perintah per hari WIB) dan
// menaikkan wake-version; eksekusi generate dilakukan Kuro dari browser
// cloud-nya, bukan script di repo ini. Kuro membaca antrean lewat
// GET /kuro/flow-generate-queue, menandai mulai/gagal, memulihkan perintah
// yang terlanjur gagal oleh handler tanpa browser (POST .../generate-cloud/
// resume, mempertahankan requestedAt dan estimasi kredit), dan mengunggah
// klip hasil lewat POST /kuro/flow-scenes/:episodeId/:sceneId/clip-upload
// sehingga status menjadi terupload untuk persetujuan user.
//
// Lampiran hasil tugas: PUT/DELETE /attachments/:key hanya KURO_TOKEN,
// GET hanya sesi dashboard. Isi di KV 'attachment:<key>' dan metadata
// (nama, tipe, ukuran, waktu) di 'attachment-meta:<key>'. Tugas menunjuk
// lampiran lewat resultAttachments pada PATCH /tasks/:id (KURO_TOKEN).
// Tipe yang diterima hanya md/txt/json, png/jpg/webp, mp4, dan pdf;
// html/js/svg aktif ditolak.
//
// Penanda perubahan: GET /wake-version publik hanya mengembalikan nomor
// versi (KV 'wake-version'), tanpa isi tugas/video/catatan. Versi naik
// hanya pada aksi user dari sesi dashboard (buat tugas, setujui/tolak
// tugas sensitif, setujui/minta revisi video final) agar penjaga ringan
// Kuro bangun hanya saat ada pekerjaan. Perubahan KURO_TOKEN tidak
// menaikkan versi. Respons di-cache singkat agar panggilan beruntun
// tidak menghabiskan kuota.
//
// Hak akses:
//   Sesi dashboard (token dari /login, umur 5 hari): buat + baca tugas,
//   setujui/tolak tugas sensitif (POST /tasks/:id/approve|reject), audit, logout.
//   KURO_TOKEN: baca tugas + ubah status/hasil. Tidak bisa membuat tugas.
//   Tugas sensitif otomatis berstatus 'persetujuan' dan menunggu persetujuan user di chat.
const CORS = {
  'Access-Control-Allow-Origin': 'https://tahukahpikiran.github.io',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-File-Name',
};
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', ...CORS, ...SECURITY },
});

const SESSION_TTL = 5 * 24 * 60 * 60; // 5 hari, detik
const LOGIN_MAX_FAIL = 5;
const LOGIN_WINDOW = 15 * 60; // detik
const LOGIN_LOCK = 30 * 60; // detik
const TASK_LIMIT_PER_HOUR = 30;
const SENSITIVE = [
  'posting', 'postingkan', 'jadwalkan', 'hapus', 'ubah jadwal',
  'kirim email', 'kirim pesan', 'bayar', 'biaya', 'ubah pengaturan',
  'push', 'deploy',
];

const bearer = (req) => {
  const header = req.headers.get('Authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
};
const clientIp = (req) => req.headers.get('CF-Connecting-IP') || 'unknown';
const clientUa = (req) => (req.headers.get('User-Agent') || '').slice(0, 120);

// Perbandingan timing-safe lewat digest SHA-256 kedua nilai.
async function timingSafeEqual(a, b) {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const va = new Uint8Array(da);
  const vb = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < va.length; i += 1) diff |= va[i] ^ vb[i];
  return diff === 0;
}
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function readTasks(env) {
  const raw = await env.TASKS_KV.get('tasks');
  return raw ? JSON.parse(raw) : [];
}
async function writeTasks(env, tasks) {
  await env.TASKS_KV.put('tasks', JSON.stringify(tasks.slice(-200)));
}
// Naikkan penanda perubahan. Baca-tulis sederhana: bila dua aksi user
// bersamaan, satu kenaikan bisa hilang, tetapi nilai akhir tetap berbeda
// dari nilai terakhir yang dilihat penjaga sehingga tetap terdeteksi.
async function bumpWakeVersion(env) {
  const current = Number(await env.TASKS_KV.get('wake-version')) || 0;
  await env.TASKS_KV.put('wake-version', String(current + 1));
  return current + 1;
}
async function handleWakeVersion(req, env) {
  const cacheKey = new Request(new URL('/wake-version', req.url).toString());
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const version = Number(await env.TASKS_KV.get('wake-version')) || 0;
  const response = new Response(JSON.stringify({ version }), {
    headers: {
      'Content-Type': 'application/json',
      ...CORS,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=30',
    },
  });
  if (cache) await cache.put(cacheKey, response.clone());
  return response;
}
async function audit(env, entry) {
  const raw = await env.TASKS_KV.get('audit');
  const log = raw ? JSON.parse(raw) : [];
  log.push({ at: new Date().toISOString(), ...entry });
  await env.TASKS_KV.put('audit', JSON.stringify(log.slice(-200)));
}

// Mengembalikan data sesi bila token Bearer adalah sesi dashboard yang valid.
async function sessionOf(req, env) {
  const token = bearer(req);
  if (!token) return null;
  const hash = await sha256Hex(token);
  const raw = await env.TASKS_KV.get(`session:${hash}`);
  if (!raw) return null;
  const session = JSON.parse(raw);
  if (new Date(session.expiresAt).getTime() <= Date.now()) return null;
  return { hash, ...session };
}
const isKuro = (req, env) => timingSafeEqual(bearer(req), env.KURO_TOKEN || '');

async function handleLogin(req, env) {
  const ip = clientIp(req);
  const failKey = `loginfail:${ip}`;
  const failRaw = await env.TASKS_KV.get(failKey);
  const fail = failRaw ? JSON.parse(failRaw) : null;
  if (fail?.lockedUntil && new Date(fail.lockedUntil).getTime() > Date.now()) {
    return json({ error: 'locked', lockedUntil: fail.lockedUntil }, 429);
  }
  const body = await req.json().catch(() => null);
  const ok = await timingSafeEqual(String(body?.passphrase || ''), env.DASHBOARD_PASSPHRASE || '');
  if (!ok) {
    const now = Date.now();
    const recent = (fail?.attempts || []).filter((at) => now - at < LOGIN_WINDOW * 1000);
    recent.push(now);
    const record = { attempts: recent };
    let ttl = LOGIN_WINDOW;
    if (recent.length >= LOGIN_MAX_FAIL) {
      record.lockedUntil = new Date(now + LOGIN_LOCK * 1000).toISOString();
      ttl = LOGIN_LOCK;
    }
    await env.TASKS_KV.put(failKey, JSON.stringify(record), { expirationTtl: ttl });
    await audit(env, { event: 'login_gagal', ip, ua: clientUa(req) });
    return json({ error: 'unauthorized' }, 401);
  }
  await env.TASKS_KV.delete(failKey);
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const hash = await sha256Hex(token);
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL * 1000).toISOString();
  await env.TASKS_KV.put(`session:${hash}`, JSON.stringify({
    createdAt, expiresAt, ip, ua: clientUa(req),
  }), { expirationTtl: SESSION_TTL });
  await audit(env, { event: 'login_sukses', ip, ua: clientUa(req) });
  return json({ token, expiresAt });
}

const LIVE_CACHE_TTL = 10 * 60; // detik
const LIVE_FORCE_WINDOW = 2 * 60; // detik, maks 1 force per sesi
const TIKTOK_REDIRECT_URI = 'https://tahukahpikiran.github.io/3d-dashboard/tiktok-callback.html';
const num = (value) => (value == null || value === '' ? null : Number(value));

async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return data;
}

async function fetchYouTubeLive(env) {
  if (!env.YOUTUBE_API_KEY) return { status: 'not_configured', message: 'YOUTUBE_API_KEY belum dipasang di Cloudflare.' };
  try {
    const handle = env.YOUTUBE_HANDLE || '@tahukahpikiran';
    const key = encodeURIComponent(env.YOUTUBE_API_KEY);
    const channelData = await fetchJson(
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&forHandle=${encodeURIComponent(handle)}&key=${key}`,
    );
    const channel = channelData?.items?.[0];
    if (!channel) return { status: 'error', message: 'Channel YouTube tidak ditemukan.' };
    const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
    let videos = [];
    if (uploads) {
      const playlist = await fetchJson(
        `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(uploads)}&maxResults=20&key=${key}`,
      );
      const ids = (playlist?.items || []).map((item) => item.contentDetails?.videoId).filter(Boolean);
      if (ids.length) {
        const detail = await fetchJson(
          `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${ids.join(',')}&key=${key}`,
        );
        videos = (detail?.items || []).map((video) => ({
          id: video.id,
          title: video.snippet?.title || '',
          publishedAt: video.snippet?.publishedAt || null,
          views: num(video.statistics?.viewCount),
          likes: num(video.statistics?.likeCount),
          comments: num(video.statistics?.commentCount),
          url: `https://www.youtube.com/watch?v=${video.id}`,
        }));
      }
    }
    return {
      status: 'ok',
      name: channel.snippet?.title || 'Tahukah Pikiran',
      subscriberCount: num(channel.statistics?.subscriberCount),
      videoCount: num(channel.statistics?.videoCount),
      totalViews: num(channel.statistics?.viewCount),
      videos,
    };
  } catch {
    return { status: 'error', message: 'Gagal membaca YouTube Data API.' };
  }
}

async function tiktokTokenRequest(env, params) {
  const response = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: env.TIKTOK_CLIENT_KEY,
      client_secret: env.TIKTOK_CLIENT_SECRET,
      ...params,
    }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token) throw new Error('token');
  return data;
}

async function fetchTikTokLive(env) {
  if (!env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET) {
    return { status: 'not_configured', message: 'Secret TikTok belum dipasang di Cloudflare.' };
  }
  const refreshToken = await env.TASKS_KV.get('tiktok-refresh');
  if (!refreshToken) return { status: 'not_configured', message: 'TikTok belum dihubungkan. Hubungkan lewat menu Data.' };
  try {
    const token = await tiktokTokenRequest(env, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    // Rotasi: refresh token lama langsung tidak berlaku, simpan penggantinya.
    if (token.refresh_token) await env.TASKS_KV.put('tiktok-refresh', token.refresh_token);
    const auth = { Authorization: `Bearer ${token.access_token}` };
    const userData = await fetchJson(
      'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username,follower_count,following_count,likes_count,video_count',
      { headers: auth },
    );
    const user = userData?.data?.user || {};
    const videoData = await fetchJson(
      'https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,create_time,share_url,view_count,like_count,comment_count,share_count',
      {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify({ max_count: 20 }),
      },
    );
    const videos = (videoData?.data?.videos || []).map((video) => ({
      id: String(video.id),
      title: video.title || video.video_description || '',
      publishedAt: video.create_time ? new Date(video.create_time * 1000).toISOString() : null,
      views: num(video.view_count),
      likes: num(video.like_count),
      comments: num(video.comment_count),
      shares: num(video.share_count),
      url: video.share_url || null,
    }));
    return {
      status: 'ok',
      name: user.display_name || user.username || 'Tahukah Pikiran',
      followerCount: num(user.follower_count),
      followingCount: num(user.following_count),
      likesCount: num(user.likes_count),
      videoCount: num(user.video_count),
      videos,
    };
  } catch {
    return { status: 'error', message: 'Gagal membaca TikTok. Hubungkan ulang bila izin kedaluwarsa.' };
  }
}


const FACEBOOK_REDIRECT_URI = 'https://tahukahpikiran.github.io/3d-dashboard/facebook-callback.html';
const FACEBOOK_PAGE_ID = '1443747985496816';
const FACEBOOK_PAGE_NAME = 'Tahukah Pikiran';
const GRAPH = 'https://graph.facebook.com/v21.0';

async function graphFetch(path, token, params = {}) {
  const query = new URLSearchParams(params);
  const response = await fetch(`${GRAPH}${path}${query.size ? `?${query}` : ''}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) {
    const error = new Error('graph');
    error.code = data?.error?.code;
    error.subcode = data?.error?.error_subcode;
    error.type = data?.error?.type;
    error.graphMessage = String(data?.error?.message || '').slice(0, 240);
    error.httpStatus = response.status;
    throw error;
  }
  return data;
}

async function facebookTokenRequest(env, params) {
  const query = new URLSearchParams({
    client_id: env.FACEBOOK_APP_ID,
    client_secret: env.FACEBOOK_APP_SECRET,
    ...params,
  });
  const response = await fetch(`${GRAPH}/oauth/access_token?${query}`);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token) {
    const error = new Error('facebook_token');
    error.code = data?.error?.code;
    throw error;
  }
  return data;
}

async function handleFacebookConnect(req, env, session, kuro) {
  if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
  if (!env.FACEBOOK_APP_ID || !env.FACEBOOK_APP_SECRET) {
    return json({ error: 'not_configured', message: 'Secret FACEBOOK_APP_ID dan FACEBOOK_APP_SECRET belum dipasang di Cloudflare.' }, 503);
  }
  const body = await req.json().catch(() => null);
  const code = String(body?.code || '').trim();
  if (!code) return json({ error: 'invalid code' }, 400);
  let userToken;
  try {
    const shortLived = await facebookTokenRequest(env, {
      redirect_uri: FACEBOOK_REDIRECT_URI,
      code,
    });
    const longLived = await facebookTokenRequest(env, {
      grant_type: 'fb_exchange_token',
      fb_exchange_token: shortLived.access_token,
    });
    userToken = longLived.access_token;
  } catch {
    return json({ error: 'exchange_failed', message: 'Kode otorisasi gagal ditukar. Kode hanya berlaku sekali dan cepat kedaluwarsa, buat kode baru lalu coba lagi.' }, 502);
  }
  let pages;
  try {
    const accounts = await graphFetch('/me/accounts', userToken, {
      fields: 'id,name,access_token',
      limit: '100',
    });
    pages = accounts?.data || [];
  } catch {
    return json({ error: 'pages_failed', message: 'Daftar Page gagal dibaca dari Facebook. Pastikan izin pages_show_list diberikan, lalu hubungkan ulang.' }, 502);
  }
  const page = pages.find((item) => String(item.id) === FACEBOOK_PAGE_ID)
    || pages.find((item) => String(item.name || '').trim().toLowerCase() === FACEBOOK_PAGE_NAME.toLowerCase());
  if (!page?.access_token) {
    return json({
      error: 'page_not_found',
      message: `Page ${FACEBOOK_PAGE_NAME} tidak ditemukan di akun yang memberi izin. Login dengan profil pengelola Page itu, lalu hubungkan ulang.`,
    }, 422);
  }
  await env.TASKS_KV.put('facebook-page', JSON.stringify({
    pageId: String(page.id),
    name: page.name || FACEBOOK_PAGE_NAME,
    accessToken: page.access_token,
    connectedAt: new Date().toISOString(),
  }));
  await env.TASKS_KV.delete('channel-live');
  await audit(env, { event: 'facebook_connected', ip: clientIp(req), pageId: String(page.id), pageName: page.name || '' });
  return json({ ok: true, pageId: String(page.id), name: page.name || FACEBOOK_PAGE_NAME });
}

function facebookErrorInfo(error) {
  const code = Number(error?.code) || null;
  const subcode = Number(error?.subcode) || null;
  return { code, subcode, type: error?.type || null };
}
function facebookErrorMessage(error, part) {
  const { code } = facebookErrorInfo(error);
  if (code === 190) return 'Izin Facebook kedaluwarsa atau dicabut. Hubungkan ulang lewat menu Data.';
  if ([10, 200, 294].includes(code)) return `${part} belum bisa dibaca karena izin Facebook kurang. Hubungkan ulang lewat menu Data dan berikan semua izin baca yang diminta.`;
  if (code === 100) return `${part} belum tersedia dari Graph API untuk Page ini. Data lain tetap ditampilkan dan antrean tetap lewat Buffer.`;
  if ([4, 17, 32, 613].includes(code)) return `${part} tertahan batas sementara Graph API. Coba muat ulang nanti; data Buffer tetap ditampilkan.`;
  return `${part} gagal dibaca dari Graph API${code ? ` (kode ${code})` : ''}. Data Buffer tetap ditampilkan.`;
}

async function fetchFacebookLive(env) {
  if (!env.FACEBOOK_APP_ID || !env.FACEBOOK_APP_SECRET) {
    return { status: 'not_configured', message: 'Secret Facebook belum dipasang di Cloudflare. Data Facebook sementara lewat Buffer.' };
  }
  const raw = await env.TASKS_KV.get('facebook-page');
  if (!raw) return { status: 'not_configured', message: 'Facebook belum dihubungkan langsung. Hubungkan lewat menu Data; sementara data lewat Buffer.' };
  let stored;
  try { stored = JSON.parse(raw); } catch { stored = null; }
  if (!stored?.accessToken || !stored?.pageId) {
    return { status: 'reconnect', message: 'Token Page Facebook tidak terbaca. Hubungkan ulang lewat menu Data.' };
  }
  const token = stored.accessToken;
  const warnings = [];
  let page;
  try {
    page = await graphFetch(`/${stored.pageId}`, token, {
      fields: 'id,name,followers_count,fan_count,link',
    });
  } catch (error) {
    if (Number(error?.code) === 190) {
      return { status: 'reconnect', message: facebookErrorMessage(error, 'Data Page Facebook'), error: facebookErrorInfo(error) };
    }
    // Satu field follower yang ditolak tidak boleh menggagalkan seluruh
    // Facebook: coba lagi hanya identitas Page yang paling dasar.
    try {
      page = await graphFetch(`/${stored.pageId}`, token, { fields: 'id,name,link' });
      warnings.push(facebookErrorMessage(error, 'Jumlah follower Facebook'));
    } catch (retryError) {
      const status = Number(retryError?.code) === 190 || [10, 200, 294].includes(Number(retryError?.code))
        ? 'reconnect' : 'error';
      return {
        status,
        message: facebookErrorMessage(retryError, 'Data Page Facebook'),
        error: facebookErrorInfo(retryError),
      };
    }
  }

  let reels = [];
  try {
    const reelData = await graphFetch(`/${stored.pageId}/video_reels`, token, {
      fields: 'id,title,description,created_time,permalink_url',
      limit: '10',
    });
    reels = await Promise.all((reelData?.data || []).map(async (reel) => {
      let views = null;
      try {
        const insights = await graphFetch(`/${reel.id}/video_insights`, token, {
          metric: 'blue_reels_play_count',
        });
        const value = insights?.data?.[0]?.values?.[0]?.value;
        views = num(typeof value === 'object' ? value?.value : value);
      } catch { views = null; }
      return {
        id: String(reel.id),
        title: reel.title || reel.description || '',
        publishedAt: reel.created_time || null,
        views,
        likes: null,
        comments: null,
        url: reel.permalink_url
          ? (reel.permalink_url.startsWith('http') ? reel.permalink_url : `https://www.facebook.com${reel.permalink_url}`)
          : null,
      };
    }));
  } catch (error) {
    if (Number(error?.code) === 190) {
      return { status: 'reconnect', message: facebookErrorMessage(error, 'Daftar Reels Facebook'), error: facebookErrorInfo(error) };
    }
    warnings.push(facebookErrorMessage(error, 'Daftar Reels Facebook'));
  }

  // Insights diminta per metrik: satu metrik yang tidak tersedia untuk
  // Page kecil atau sudah deprecated tidak menghapus metrik lainnya.
  const insights = {};
  for (const metric of ['page_views_total', 'page_post_engagements', 'page_media_view']) {
    try {
      const insightData = await graphFetch(`/${stored.pageId}/insights`, token, {
        metric,
        period: 'days_28',
      });
      for (const item of insightData?.data || []) {
        const values = item.values || [];
        const latest = values[values.length - 1]?.value;
        const parsed = num(typeof latest === 'object' ? latest?.value : latest);
        if (parsed != null) insights[item.name] = parsed;
      }
    } catch (error) {
      if (Number(error?.code) === 190) {
        return { status: 'reconnect', message: facebookErrorMessage(error, 'Insights Facebook'), error: facebookErrorInfo(error) };
      }
      warnings.push(facebookErrorMessage(error, `Insights Facebook ${metric}`));
    }
  }

  return {
    status: warnings.length ? 'partial' : 'ok',
    pageId: String(page.id || stored.pageId),
    name: page.name || stored.name || FACEBOOK_PAGE_NAME,
    followerCount: num(page.followers_count ?? page.fan_count),
    fanCount: num(page.fan_count),
    link: page.link || null,
    videos: reels,
    insights: Object.keys(insights).length ? insights : null,
    ...(warnings.length ? { warnings, message: warnings.join(' ') } : {}),
  };
}

async function handleChannelLive(req, env, url, session) {
  if (!session) return json({ error: 'unauthorized' }, 401);
  const force = url.searchParams.get('force') === '1';
  if (force) {
    const forceKey = `liveforce:${session.hash}`;
    const last = Number(await env.TASKS_KV.get(forceKey)) || 0;
    const wait = LIVE_FORCE_WINDOW - Math.floor((Date.now() - last) / 1000);
    if (last && wait > 0) return json({ error: 'rate_limited', retryAfterSeconds: wait }, 429);
    await env.TASKS_KV.put(forceKey, String(Date.now()), { expirationTtl: LIVE_FORCE_WINDOW });
  } else {
    const cached = await env.TASKS_KV.get('channel-live');
    if (cached) return json({ ...JSON.parse(cached), cached: true });
  }
  const [youtube, tiktok, facebook] = await Promise.all([fetchYouTubeLive(env), fetchTikTokLive(env), fetchFacebookLive(env)]);
  const payload = {
    fetchedAt: new Date().toISOString(),
    cached: false,
    tiktokConnected: tiktok.status === 'ok' || Boolean(await env.TASKS_KV.get('tiktok-refresh')),
    facebookConnected: ['ok', 'partial'].includes(facebook.status) || Boolean(await env.TASKS_KV.get('facebook-page')),
    youtube,
    tiktok,
    facebook,
  };
  if (youtube.status === 'ok' || tiktok.status === 'ok' || ['ok', 'partial'].includes(facebook.status)) {
    await env.TASKS_KV.put('channel-live', JSON.stringify(payload), { expirationTtl: LIVE_CACHE_TTL });
  }
  return json(payload);
}

async function handleTikTokConnect(req, env, session) {
  if (!session) return json({ error: 'unauthorized' }, 401);
  if (!env.TIKTOK_CLIENT_KEY || !env.TIKTOK_CLIENT_SECRET) {
    return json({ error: 'not_configured', message: 'Secret TikTok belum dipasang di Cloudflare.' }, 503);
  }
  const body = await req.json().catch(() => null);
  const code = String(body?.code || '').trim();
  if (!code) return json({ error: 'invalid code' }, 400);
  try {
    const token = await tiktokTokenRequest(env, {
      grant_type: 'authorization_code',
      code: decodeURIComponent(code),
      redirect_uri: TIKTOK_REDIRECT_URI,
    });
    if (!token.refresh_token) return json({ error: 'no_refresh_token' }, 502);
    await env.TASKS_KV.put('tiktok-refresh', token.refresh_token);
    await env.TASKS_KV.delete('channel-live');
    await audit(env, { event: 'tiktok_connected', ip: clientIp(req) });
    return json({ ok: true });
  } catch {
    return json({ error: 'exchange_failed', message: 'Kode otorisasi gagal ditukar. Kode hanya berlaku sekali dan cepat kedaluwarsa, buat kode baru lalu coba lagi.' }, 502);
  }
}

const YOUTUBE_REDIRECT_URI = 'https://tahukahpikiran.github.io/3d-dashboard/youtube-callback.html';

async function youtubeTokenRequest(env, params) {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET,
      ...params,
    }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.access_token) {
    const error = new Error('youtube_token');
    error.code = data?.error || '';
    throw error;
  }
  return data;
}

async function handleYouTubeConnect(req, env, session) {
  if (!session) return json({ error: 'unauthorized' }, 401);
  if (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET) {
    return json({ error: 'not_configured', message: 'Secret YOUTUBE_CLIENT_ID dan YOUTUBE_CLIENT_SECRET belum dipasang di Cloudflare.' }, 503);
  }
  const body = await req.json().catch(() => null);
  const code = String(body?.code || '').trim();
  if (!code) return json({ error: 'invalid code' }, 400);
  try {
    const token = await youtubeTokenRequest(env, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: YOUTUBE_REDIRECT_URI,
    });
    if (!token.refresh_token) {
      return json({
        error: 'no_refresh_token',
        message: 'Google tidak memberi refresh token. Hubungkan ulang dari halaman otorisasi (prompt consent) lalu simpan kode barunya.',
      }, 502);
    }
    await env.TASKS_KV.put('youtube-refresh', token.refresh_token);
    await env.TASKS_KV.delete('youtube-queue');
    await audit(env, { event: 'youtube_connected', ip: clientIp(req) });
    return json({ ok: true });
  } catch {
    return json({ error: 'exchange_failed', message: 'Kode otorisasi gagal ditukar. Kode hanya berlaku sekali dan cepat kedaluwarsa, buat kode baru lalu coba lagi.' }, 502);
  }
}

async function fetchYouTubeQueue(env) {
  const base = { fetchedAt: new Date().toISOString(), cached: false, scheduled: [], drafts: [] };
  if (!env.YOUTUBE_CLIENT_ID || !env.YOUTUBE_CLIENT_SECRET) {
    return {
      ...base, connected: false, status: 'not_configured',
      message: 'Secret OAuth YouTube belum dipasang di Cloudflare.',
    };
  }
  const refreshToken = await env.TASKS_KV.get('youtube-refresh');
  if (!refreshToken) {
    return {
      ...base, connected: false, status: 'not_connected',
      message: 'YouTube belum dihubungkan. Hubungkan lewat menu Data.',
    };
  }
  try {
    const token = await youtubeTokenRequest(env, {
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    const auth = { Authorization: `Bearer ${token.access_token}` };
    const channelData = await fetchJson(
      'https://www.googleapis.com/youtube/v3/channels?part=contentDetails,snippet&mine=true',
      { headers: auth },
    );
    const channel = channelData?.items?.[0];
    if (!channel) {
      return { ...base, connected: true, status: 'error', message: 'Channel YouTube tidak ditemukan untuk akun ini.' };
    }
    const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
    let videos = [];
    if (uploads) {
      const playlist = await fetchJson(
        `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploads)}&maxResults=50`,
        { headers: auth },
      );
      const ids = (playlist?.items || []).map((item) => item.contentDetails?.videoId).filter(Boolean);
      if (ids.length) {
        const detail = await fetchJson(
          `https://www.googleapis.com/youtube/v3/videos?part=snippet,status&id=${ids.join(',')}`,
          { headers: auth },
        );
        videos = detail?.items || [];
      }
    }
    const now = Date.now();
    const scheduled = [];
    const drafts = [];
    for (const video of videos) {
      const publishAt = video.status?.publishAt || null;
      const privacyStatus = video.status?.privacyStatus || '';
      const entry = {
        id: video.id,
        title: video.snippet?.title || 'Tanpa judul',
        privacyStatus,
        url: `https://www.youtube.com/watch?v=${video.id}`,
      };
      if (publishAt && new Date(publishAt).getTime() > now) {
        scheduled.push({ ...entry, publishAt });
      } else if (privacyStatus === 'private' || privacyStatus === 'unlisted') {
        drafts.push({ ...entry, publishedAt: video.snippet?.publishedAt || null });
      }
    }
    scheduled.sort((a, b) => new Date(a.publishAt) - new Date(b.publishAt));
    drafts.sort((a, b) => new Date(b.publishedAt || 0) - new Date(a.publishedAt || 0));
    return {
      ...base,
      connected: true,
      status: 'ok',
      channelTitle: channel.snippet?.title || 'Tahukah Pikiran',
      scheduled,
      drafts: drafts.slice(0, 20),
    };
  } catch (error) {
    if (error?.code === 'invalid_grant') {
      return {
        ...base, connected: false, status: 'reconnect',
        message: 'Izin YouTube kedaluwarsa atau dicabut. Hubungkan ulang lewat menu Data.',
      };
    }
    return { ...base, connected: true, status: 'error', message: 'Gagal membaca antrean YouTube.' };
  }
}

async function handleYouTubeQueue(req, env, url, session) {
  if (!session) return json({ error: 'unauthorized' }, 401);
  const force = url.searchParams.get('force') === '1';
  if (force) {
    const forceKey = `ytqueueforce:${session.hash}`;
    const last = Number(await env.TASKS_KV.get(forceKey)) || 0;
    const wait = LIVE_FORCE_WINDOW - Math.floor((Date.now() - last) / 1000);
    if (last && wait > 0) return json({ error: 'rate_limited', retryAfterSeconds: wait }, 429);
    await env.TASKS_KV.put(forceKey, String(Date.now()), { expirationTtl: LIVE_FORCE_WINDOW });
  } else {
    const cached = await env.TASKS_KV.get('youtube-queue');
    if (cached) return json({ ...JSON.parse(cached), cached: true });
  }
  const payload = await fetchYouTubeQueue(env);
  if (payload.status === 'ok') {
    await env.TASKS_KV.put('youtube-queue', JSON.stringify(payload), { expirationTtl: LIVE_CACHE_TTL });
  }
  return json(payload);
}

const SCHEDULE_STATUSES = ['menunggu', 'dikerjakan', 'selesai', 'bermasalah'];
async function readSchedules(env) {
  const raw = await env.TASKS_KV.get('work-schedules');
  const list = raw ? JSON.parse(raw) : [];
  return Array.isArray(list) ? list : [];
}
function cleanSchedule(item, now) {
  if (!item || typeof item !== 'object') return null;
  const id = String(item.id || '').trim().slice(0, 80);
  const title = String(item.title || '').trim().slice(0, 200);
  const runAt = String(item.runAt || '');
  if (!id || !title || Number.isNaN(new Date(runAt).getTime())) return null;
  return {
    id,
    title,
    employeeId: String(item.employeeId || 'monitor').slice(0, 40),
    runAt: new Date(runAt).toISOString(),
    status: SCHEDULE_STATUSES.includes(item.status) ? item.status : 'menunggu',
    result: String(item.result || '').slice(0, 2000),
    updatedAt: item.updatedAt && !Number.isNaN(new Date(item.updatedAt).getTime())
      ? new Date(item.updatedAt).toISOString() : now,
  };
}

const STAGE_KEYS = ['naskah', 'produksi', 'qc', 'konfirmasi', 'penjadwalan', 'tayang', 'evaluasi'];
const BATCH_STATUSES = ['menunggu', 'dikerjakan', 'selesai', 'menunggu_konfirmasi', 'revisi', 'bermasalah', 'terjadwal', 'tayang'];
const PREVIEW_MAX_BYTES = 24 * 1024 * 1024;
const cleanText = (value, max) => String(value || '').slice(0, max);
const cleanDate = (value, fallback = null) => (
  value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toISOString() : fallback
);
async function readBatches(env) {
  const raw = await env.TASKS_KV.get('production-batches');
  const list = raw ? JSON.parse(raw) : [];
  return Array.isArray(list) ? list : [];
}
function cleanStage(stage, now) {
  if (!stage || !STAGE_KEYS.includes(stage.key)) return null;
  return {
    key: stage.key,
    label: cleanText(stage.label, 80) || stage.key,
    employeeId: cleanText(stage.employeeId, 40),
    status: BATCH_STATUSES.includes(stage.status) ? stage.status : 'menunggu',
    note: cleanText(stage.note, 1000),
    updatedAt: cleanDate(stage.updatedAt, now),
  };
}
function cleanVideo(video, now) {
  if (!video || typeof video !== 'object') return null;
  const id = cleanText(video.id, 80).trim();
  const code = cleanText(video.code, 40).trim();
  if (!id || !code) return null;
  return {
    id,
    code,
    title: cleanText(video.title, 300),
    part: [1, 2].includes(Number(video.part)) ? Number(video.part) : 1,
    topic: cleanText(video.topic, 200),
    airDate: cleanDate(video.airDate),
    status: BATCH_STATUSES.includes(video.status) ? video.status : 'menunggu',
    previewKey: /^[A-Za-z0-9._-]{1,120}$/.test(video.previewKey || '') ? video.previewKey : '',
    previewSize: Number.isFinite(Number(video.previewSize)) ? Math.max(0, Number(video.previewSize)) : 0,
    revisionNote: cleanText(video.revisionNote, 2000),
    approvedAt: cleanDate(video.approvedAt),
    updatedAt: cleanDate(video.updatedAt, now),
  };
}
function cleanBatch(batch, now) {
  if (!batch || typeof batch !== 'object') return null;
  const id = cleanText(batch.id, 80).trim();
  const label = cleanText(batch.label, 120).trim();
  if (!id || !label) return null;
  const stages = Array.isArray(batch.stages) ? batch.stages.map((stage) => cleanStage(stage, now)) : [];
  const videos = Array.isArray(batch.videos) ? batch.videos.map((video) => cleanVideo(video, now)) : [];
  if (stages.some((stage) => !stage) || videos.some((video) => !video)) return null;
  if (stages.length > 20 || videos.length > 40) return null;
  return {
    id,
    label,
    airStart: cleanDate(batch.airStart),
    airEnd: cleanDate(batch.airEnd),
    stage: STAGE_KEYS.includes(batch.stage) ? batch.stage : 'naskah',
    stages,
    videos,
    notify: Boolean(batch.notify),
    createdAt: cleanDate(batch.createdAt, now),
    updatedAt: cleanDate(batch.updatedAt, now),
  };
}
async function writeBatches(env, batches) {
  await env.TASKS_KV.put('production-batches', JSON.stringify(batches.slice(-24)));
}

const LONGFORM_STAGE_KEYS = [
  'struktur', 'tes_adegan', 'persetujuan_gaya', 'produksi_bab', 'qc',
  'konfirmasi_final', 'penjadwalan', 'tayang', 'evaluasi',
];
const LONGFORM_GATE_KEYS = ['persetujuan_gaya', 'konfirmasi_final'];
async function readLongform(env) {
  const raw = await env.TASKS_KV.get('longform-episodes');
  const list = raw ? JSON.parse(raw) : [];
  return Array.isArray(list) ? list : [];
}
async function writeLongform(env, episodes) {
  await env.TASKS_KV.put('longform-episodes', JSON.stringify(episodes.slice(-24)));
}
// Satu keputusan, satu gerbang: tugas produksi yang terhubung episode
// long-form tidak punya persetujuan sendiri di Papan tugas. Keputusannya
// hanya gerbang Persetujuan gaya / Konfirmasi final di tab Long-form,
// dan keputusan gerbang menyinkronkan status tugas terkait otomatis.
function matchLongformEpisode(task, episodes) {
  if (!task || !episodes.length) return null;
  if (task.longformEpisodeId) {
    const linked = episodes.find((episode) => episode.id === task.longformEpisodeId);
    if (linked) return linked;
  }
  const text = `${task.title || ''} ${task.instruction || ''}`.toLowerCase();
  const byName = episodes.find((episode) => (
    (episode.code && text.includes(String(episode.code).toLowerCase()))
    || (episode.title && text.includes(String(episode.title).toLowerCase()))
  ));
  if (byName) return byName;
  const episodeNumber = text.match(/episode\s*0*(\d+)/);
  if (episodeNumber) {
    const byNumber = episodes.find((episode) => {
      const idNumber = String(episode.id).match(/episode-0*(\d+)/);
      const codeNumber = String(episode.code || '').match(/0*(\d+)/);
      return (idNumber && Number(idNumber[1]) === Number(episodeNumber[1]))
        || (codeNumber && Number(codeNumber[1]) === Number(episodeNumber[1]));
    });
    if (byNumber) return byNumber;
  }
  if (task.employeeId === 'long-form' && /long-?form|episode/.test(text) && episodes.length === 1) {
    return episodes[0];
  }
  return null;
}
function pendingLongformGate(episode) {
  return episode?.stages?.find(
    (stage) => LONGFORM_GATE_KEYS.includes(stage.key) && stage.status === 'menunggu_konfirmasi',
  ) || null;
}
function annotateLongformTask(task, episodes) {
  const episode = matchLongformEpisode(task, episodes);
  if (!episode) return task;
  const gate = pendingLongformGate(episode);
  return {
    ...task,
    longformEpisodeId: episode.id,
    gateManaged: true,
    longformGate: gate
      ? { episodeId: episode.id, stageKey: gate.key, label: gate.label, status: gate.status }
      : { episodeId: episode.id, stageKey: episode.stage, label: '', status: 'tidak_ada_gerbang_menunggu' },
  };
}
async function syncLongformTasksAfterGate(env, episode, stage, approve, note, now) {
  const tasks = await readTasks(env);
  let changed = false;
  for (const task of tasks) {
    const linked = matchLongformEpisode(task, [episode]);
    if (!linked || task.status === 'selesai') continue;
    task.longformEpisodeId = episode.id;
    task.gateManaged = true;
    task.status = 'dikerjakan';
    task.result = approve
      ? `${stage.label} disetujui di gerbang Long-form. Produksi lanjut tanpa persetujuan kedua.`
      : `Revisi diminta pada ${stage.label} di gerbang Long-form.${note ? ` Catatan: ${note}` : ''}`;
    task.updatedAt = now;
    changed = true;
  }
  if (changed) await writeTasks(env, tasks);
  return changed;
}
function cleanEmployeeIds(value, fallback) {
  const list = Array.isArray(value) ? value : (fallback ? [fallback] : []);
  const cleaned = [...new Set(list.map((item) => cleanText(item, 40).trim()).filter(Boolean))];
  return cleaned.length && cleaned.length <= 4 ? cleaned : null;
}
function cleanGateDecision(item) {
  if (!item || !['approve', 'revise'].includes(item.decision)) return null;
  return {
    decision: item.decision,
    note: cleanText(item.note, 2000),
    at: cleanDate(item.at, new Date().toISOString()),
  };
}
function cleanLongformStage(stage, now) {
  if (!stage || !LONGFORM_STAGE_KEYS.includes(stage.key)) return null;
  const employeeIds = cleanEmployeeIds(stage.employeeIds, stage.employeeId);
  const attachments = cleanAttachments(stage.attachments || []);
  const decisionsRaw = Array.isArray(stage.decisions) ? stage.decisions : [];
  const decisions = decisionsRaw.map(cleanGateDecision);
  if (!employeeIds || !attachments || decisionsRaw.length > 20 || decisions.some((item) => !item)) return null;
  return {
    key: stage.key,
    label: cleanText(stage.label, 80) || stage.key,
    employeeId: employeeIds[0],
    employeeIds,
    status: BATCH_STATUSES.includes(stage.status) ? stage.status : 'menunggu',
    note: cleanText(stage.note, 2000),
    attachments,
    revisionNote: cleanText(stage.revisionNote, 2000),
    approvedAt: cleanDate(stage.approvedAt),
    decisions,
    updatedAt: cleanDate(stage.updatedAt, now),
  };
}
function cleanLongformChapter(chapter, now) {
  if (!chapter || typeof chapter !== 'object') return null;
  const id = cleanText(chapter.id, 80).trim();
  const title = cleanText(chapter.title, 200).trim();
  const attachments = cleanAttachments(chapter.attachments || []);
  if (!id || !title || !attachments) return null;
  return {
    id,
    title,
    timeRange: cleanText(chapter.timeRange, 40),
    keyword: cleanText(chapter.keyword, 80),
    status: BATCH_STATUSES.includes(chapter.status) ? chapter.status : 'menunggu',
    note: cleanText(chapter.note, 2000),
    attachments,
    updatedAt: cleanDate(chapter.updatedAt, now),
  };
}
function cleanLongformEpisode(episode, now) {
  if (!episode || typeof episode !== 'object') return null;
  const id = cleanText(episode.id, 80).trim();
  const title = cleanText(episode.title, 300).trim();
  if (!id || !title) return null;
  const stagesRaw = Array.isArray(episode.stages) ? episode.stages : [];
  const chaptersRaw = Array.isArray(episode.chapters) ? episode.chapters : [];
  if (stagesRaw.length > LONGFORM_STAGE_KEYS.length || chaptersRaw.length > 40) return null;
  const stages = stagesRaw.map((stage) => cleanLongformStage(stage, now));
  const chapters = chaptersRaw.map((chapter) => cleanLongformChapter(chapter, now));
  if (stages.some((stage) => !stage) || chapters.some((chapter) => !chapter)) return null;
  if (new Set(stages.map((stage) => stage.key)).size !== stages.length) return null;
  if (new Set(chapters.map((chapter) => chapter.id)).size !== chapters.length) return null;
  return {
    id,
    code: cleanText(episode.code, 40),
    title,
    targetDuration: cleanText(episode.targetDuration, 60),
    stage: LONGFORM_STAGE_KEYS.includes(episode.stage) ? episode.stage : 'struktur',
    stages,
    chapters,
    notify: Boolean(episode.notify),
    note: cleanText(episode.note, 2000),
    airDate: cleanDate(episode.airDate),
    createdAt: cleanDate(episode.createdAt, now),
    updatedAt: cleanDate(episode.updatedAt, now),
  };
}


const ACTIVITY_SCOPES = ['longform', 'batch', 'task', 'schedule', 'system'];
const ACTIVITY_STATUSES = ['dikerjakan', 'selesai', 'menunggu_konfirmasi', 'revisi', 'bermasalah', 'info'];
const ACTIVITY_LIMIT = 500;
async function readActivity(env) {
  const raw = await env.TASKS_KV.get('activity-log');
  const list = raw ? JSON.parse(raw) : [];
  return Array.isArray(list) ? list : [];
}
function cleanActivityEntry(entry, now) {
  if (!entry || typeof entry !== 'object') return null;
  const title = cleanText(entry.title, 120).trim();
  if (!title) return null;
  if (!ACTIVITY_SCOPES.includes(entry.scope)) return null;
  if (!ACTIVITY_STATUSES.includes(entry.status)) return null;
  const employeeId = cleanText(entry.employeeId, 40).trim();
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(employeeId)) return null;
  const refId = cleanText(entry.refId, 120).trim();
  if (refId && !/^[A-Za-z0-9._:-]{1,120}$/.test(refId)) return null;
  const id = cleanText(entry.id, 80).trim();
  const attachments = entry.attachments === undefined ? [] : cleanAttachments(entry.attachments);
  if (!attachments) return null;
  const parsedAt = cleanDate(entry.at, now);
  return {
    id: /^[A-Za-z0-9._-]{1,80}$/.test(id) ? id : `act-${now.replace(/[^0-9]/g, '')}-${Math.random().toString(36).slice(2, 8)}`,
    // Waktu masa depan di-clamp ke sekarang agar log tidak melompat
    // mendahului kejadian nyata dan mengacaukan urutan/label terbaru.
    at: parsedAt > now ? now : parsedAt,
    employeeId,
    scope: entry.scope,
    refId,
    title,
    detail: cleanText(entry.detail, 1000),
    status: entry.status,
    attachments,
  };
}
async function appendActivity(env, entry) {
  const now = new Date().toISOString();
  const cleaned = cleanActivityEntry(entry, now);
  if (!cleaned) return null;
  const list = await readActivity(env);
  list.push(cleaned);
  await env.TASKS_KV.put('activity-log', JSON.stringify(list.slice(-ACTIVITY_LIMIT)));
  return cleaned;
}

const ATTACHMENT_TYPES = {
  md: { contentType: 'text/markdown', kind: 'markdown', maxBytes: 2 * 1024 * 1024, accepted: ['text/markdown', 'text/plain', 'text/x-markdown'] },
  txt: { contentType: 'text/plain', kind: 'text', maxBytes: 2 * 1024 * 1024, accepted: ['text/plain'] },
  json: { contentType: 'application/json', kind: 'json', maxBytes: 2 * 1024 * 1024, accepted: ['application/json', 'text/plain'] },
  png: { contentType: 'image/png', kind: 'image', maxBytes: 10 * 1024 * 1024, accepted: ['image/png'] },
  jpg: { contentType: 'image/jpeg', kind: 'image', maxBytes: 10 * 1024 * 1024, accepted: ['image/jpeg'] },
  jpeg: { contentType: 'image/jpeg', kind: 'image', maxBytes: 10 * 1024 * 1024, accepted: ['image/jpeg'] },
  webp: { contentType: 'image/webp', kind: 'image', maxBytes: 10 * 1024 * 1024, accepted: ['image/webp'] },
  mp4: { contentType: 'video/mp4', kind: 'video', maxBytes: PREVIEW_MAX_BYTES, accepted: ['video/mp4'] },
  pdf: { contentType: 'application/pdf', kind: 'pdf', maxBytes: PREVIEW_MAX_BYTES, accepted: ['application/pdf'] },
};
const attachmentExtension = (name) => String(name || '').trim().toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
function cleanAttachmentName(value) {
  let decoded = String(value || '');
  try { decoded = decodeURIComponent(decoded); } catch { /* nama apa adanya */ }
  return decoded.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 180);
}
function cleanAttachment(item) {
  if (!item || typeof item !== 'object') return null;
  const key = cleanText(item.key, 120).trim();
  const name = cleanAttachmentName(item.name);
  const spec = ATTACHMENT_TYPES[attachmentExtension(name)];
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(key) || !name || !spec) return null;
  const size = Number(item.size);
  return {
    key,
    name,
    contentType: spec.contentType,
    kind: spec.kind,
    size: Number.isFinite(size) ? Math.max(0, Math.min(size, spec.maxBytes)) : 0,
    uploadedAt: cleanDate(item.uploadedAt, new Date().toISOString()),
  };
}
function cleanAttachments(list) {
  if (!Array.isArray(list) || list.length > 10) return null;
  const cleaned = list.map(cleanAttachment);
  return cleaned.some((item) => !item) ? null : cleaned;
}
function attachmentBytesLookValid(bytes, extension) {
  const view = new Uint8Array(bytes);
  const starts = (signature, offset = 0) => signature.every((byte, index) => view[offset + index] === byte);
  if (['md', 'txt', 'json'].includes(extension)) return !view.includes(0);
  if (extension === 'png') return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (extension === 'jpg' || extension === 'jpeg') return starts([0xff, 0xd8, 0xff]);
  if (extension === 'webp') return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
  if (extension === 'pdf') return starts([0x25, 0x50, 0x44, 0x46, 0x2d]);
  if (extension === 'mp4') return starts([0x66, 0x74, 0x79, 0x70], 4);
  return false;
}
async function handleAttachment(req, env, key, session, kuro) {
  if (req.method === 'PUT') {
    if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
    const name = cleanAttachmentName(req.headers.get('X-File-Name') || '');
    const extension = attachmentExtension(name);
    const spec = ATTACHMENT_TYPES[extension];
    const declaredType = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!name || !spec || !spec.accepted.includes(declaredType)) {
      return json({
        error: 'attachment_type_not_allowed',
        message: 'Lampiran hanya boleh md, txt, json, png, jpg, webp, mp4, atau pdf dengan tipe isi yang cocok.',
      }, 415);
    }
    const declared = Number(req.headers.get('Content-Length')) || 0;
    if (declared > spec.maxBytes) return json({ error: 'attachment_too_large', maxBytes: spec.maxBytes }, 413);
    const bytes = await req.arrayBuffer();
    if (!bytes.byteLength) return json({ error: 'empty attachment' }, 400);
    if (bytes.byteLength > spec.maxBytes) return json({ error: 'attachment_too_large', maxBytes: spec.maxBytes }, 413);
    if (!attachmentBytesLookValid(bytes, extension)) {
      return json({ error: 'attachment_content_mismatch', message: 'Isi file tidak cocok dengan ekstensinya.' }, 415);
    }
    if (extension === 'json') {
      try { JSON.parse(new TextDecoder().decode(bytes)); } catch {
        return json({ error: 'invalid_json', message: 'File JSON tidak valid.' }, 400);
      }
    }
    const attachment = {
      key, name, contentType: spec.contentType, kind: spec.kind,
      size: bytes.byteLength, uploadedAt: new Date().toISOString(),
    };
    await env.TASKS_KV.put(`attachment:${key}`, bytes);
    await env.TASKS_KV.put(`attachment-meta:${key}`, JSON.stringify(attachment));
    await audit(env, { event: 'attachment_upload', attachmentKey: key, name, contentType: spec.contentType, size: bytes.byteLength });
    return json({ ok: true, attachment });
  }
  if (req.method === 'GET') {
    if (!session) return json({ error: 'unauthorized' }, 401);
    const metaRaw = await env.TASKS_KV.get(`attachment-meta:${key}`);
    const stored = await env.TASKS_KV.get(`attachment:${key}`, 'arrayBuffer');
    if (!metaRaw || !stored) return json({ error: 'not found' }, 404);
    let meta;
    try { meta = cleanAttachment(JSON.parse(metaRaw)); } catch { meta = null; }
    if (!meta) return json({ error: 'not found' }, 404);
    const total = stored.byteLength;
    const headers = {
      'Content-Type': meta.contentType,
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
      'Accept-Ranges': 'bytes',
      ...CORS, ...SECURITY,
    };
    const rangeMatch = (req.headers.get('Range') || '').match(/^bytes=(\d*)-(\d*)$/);
    if (rangeMatch && (rangeMatch[1] !== '' || rangeMatch[2] !== '')) {
      let start; let end;
      if (rangeMatch[1] === '') {
        start = Math.max(0, total - Number(rangeMatch[2])); end = total - 1;
      } else {
        start = Number(rangeMatch[1]);
        end = rangeMatch[2] === '' ? total - 1 : Math.min(Number(rangeMatch[2]), total - 1);
      }
      if (start > end || start >= total) {
        return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${total}` } });
      }
      const slice = stored.slice(start, end + 1);
      return new Response(slice, {
        status: 206,
        headers: { ...headers, 'Content-Length': String(slice.byteLength), 'Content-Range': `bytes ${start}-${end}/${total}` },
      });
    }
    return new Response(stored, { headers: { ...headers, 'Content-Length': String(total) } });
  }
  if (req.method === 'DELETE') {
    if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
    await env.TASKS_KV.delete(`attachment:${key}`);
    await env.TASKS_KV.delete(`attachment-meta:${key}`);
    await audit(env, { event: 'attachment_delete', attachmentKey: key });
    return json({ ok: true, key });
  }
  return json({ error: 'not found' }, 404);
}

const FLOW_SCENE_STATUSES = [
  'menunggu_generate', 'diminta_cloud', 'dikerjakan_cloud',
  'terupload', 'disetujui', 'generate_ulang',
];
const FLOW_CLOUD_CREDIT_PER_SCENE = 10;
const FLOW_CLOUD_DAILY_CREDIT_CAP = 50;
const FLOW_CLOUD_REQUEST_STATUSES = ['diminta', 'dikerjakan', 'selesai', 'gagal', 'dibatalkan'];
function cleanFlowCloudRequest(item) {
  if (!item || typeof item !== 'object') return null;
  if (!FLOW_CLOUD_REQUEST_STATUSES.includes(item.status)) return null;
  const credit = Number(item.creditEstimate);
  return {
    status: item.status,
    requestedAt: cleanDate(item.requestedAt),
    requestedBy: 'dashboard',
    creditEstimate: Number.isFinite(credit)
      ? Math.max(0, Math.min(Math.floor(credit), FLOW_CLOUD_DAILY_CREDIT_CAP))
      : FLOW_CLOUD_CREDIT_PER_SCENE,
    model: cleanText(item.model, 80) || 'Veo 3.1 Lite',
    durationSeconds: 8,
    batchId: cleanText(item.batchId, 80),
    startedAt: cleanDate(item.startedAt),
    finishedAt: cleanDate(item.finishedAt),
    failureNote: cleanText(item.failureNote, 2000),
  };
}
function flowWibDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date);
}
// Kredit perintah hari ini (WIB), rumus yang sama persis dengan
// frontend flowCreditOrderedToday: hitung dari riwayat keputusan
// cloud_request hari ini per adegan (perintah berulang pada adegan
// yang sama tetap terhitung, bukan hanya cloudRequest terakhir yang
// tertimpa perintah berikutnya). Perintah yang dibatalkan lewat
// cloud_cancel tidak dihitung; yang gagal tetap dihitung karena
// kredit Flow mungkin sudah terpakai. Perintah aktif
// (diminta/dikerjakan) dari hari sebelumnya ikut batas hari ini
// karena generate-nya baru berjalan sekarang.
function flowCloudCreditsUsedToday(scenes, now = new Date()) {
  const today = flowWibDateKey(now);
  let total = 0;
  for (const scene of scenes || []) {
    const unmatched = [];
    const decisions = [...(scene?.decisions || [])]
      .sort((a, b) => String(a?.at || '').localeCompare(String(b?.at || '')));
    for (const item of decisions) {
      if (item?.decision === 'cloud_request') unmatched.push(item);
      else if (item?.decision === 'cloud_cancel' && unmatched.length) unmatched.pop();
    }
    for (const item of unmatched) {
      const at = new Date(item.at);
      if (!Number.isNaN(at.getTime()) && flowWibDateKey(at) === today) {
        total += Number(item.creditEstimate) || FLOW_CLOUD_CREDIT_PER_SCENE;
      }
    }
    const request = scene?.cloudRequest;
    if (!request?.requestedAt) continue;
    const requested = new Date(request.requestedAt);
    if (Number.isNaN(requested.getTime())) continue;
    const requestedDay = flowWibDateKey(requested);
    if (['diminta', 'dikerjakan'].includes(request.status) && requestedDay < today) {
      total += Number(request.creditEstimate) || FLOW_CLOUD_CREDIT_PER_SCENE;
    } else if (request.status !== 'dibatalkan' && requestedDay === today
      && !unmatched.some((item) => new Date(item.at).getTime() === requested.getTime())) {
      // Data lama tanpa riwayat keputusan yang cocok: cloudRequest
      // hari ini tetap terhitung sekali.
      total += Number(request.creditEstimate) || FLOW_CLOUD_CREDIT_PER_SCENE;
    }
  }
  return total;
}
function newFlowCloudRequest(now, batchId = '') {
  return {
    status: 'diminta',
    requestedAt: now,
    requestedBy: 'dashboard',
    creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
    model: 'Veo 3.1 Lite',
    durationSeconds: 8,
    batchId,
    startedAt: null,
    finishedAt: null,
    failureNote: '',
  };
}
async function readFlowScenes(env) {
  const raw = await env.TASKS_KV.get('flow-scenes');
  const list = raw ? JSON.parse(raw) : [];
  return Array.isArray(list) ? list : [];
}
async function writeFlowScenes(env, scenes) {
  await env.TASKS_KV.put('flow-scenes', JSON.stringify(scenes.slice(-400)));
}
function cleanFlowDecision(item) {
  if (!item || !['approve', 'regenerate', 'upload', 'cloud_request', 'cloud_cancel', 'cloud_upload', 'cloud_failed', 'cloud_resumed'].includes(item.decision)) return null;
  const credit = Number(item.creditEstimate);
  return {
    decision: item.decision,
    note: cleanText(item.note, 2000),
    at: cleanDate(item.at, new Date().toISOString()),
    ...(Number.isFinite(credit) && credit > 0
      ? { creditEstimate: Math.min(Math.floor(credit), FLOW_CLOUD_DAILY_CREDIT_CAP) }
      : {}),
  };
}
// Membersihkan adegan dari Kuro. Field milik user (status, klip, catatan,
// riwayat keputusan, waktu upload/setujui) tidak diambil dari payload Kuro;
// pemanggil menggabungkannya dari data lama agar keputusan user tidak
// tertimpa sinkronisasi.
function cleanFlowScene(scene, now) {
  if (!scene || typeof scene !== 'object') return null;
  const id = cleanText(scene.id, 80).trim();
  const episodeId = cleanText(scene.episodeId, 80).trim();
  const chapterId = cleanText(scene.chapterId, 80).trim();
  const title = cleanText(scene.title, 200).trim();
  const prompt = cleanText(scene.prompt, 4000).trim();
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(id)) return null;
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(episodeId)) return null;
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(chapterId)) return null;
  if (!title || !prompt) return null;
  const duration = Number(scene.durationSeconds);
  const order = Number(scene.order);
  const priority = Number(scene.priority);
  return {
    id,
    episodeId,
    chapterId,
    order: Number.isFinite(order) ? Math.max(0, Math.min(Math.floor(order), 999)) : 0,
    title,
    durationSeconds: Number.isFinite(duration) ? Math.max(1, Math.min(duration, 60)) : 8,
    prompt,
    negativePrompt: cleanText(scene.negativePrompt, 1000),
    consistencyNote: cleanText(scene.consistencyNote, 2000),
    priority: Number.isFinite(priority) && priority > 0 ? Math.min(Math.floor(priority), 999) : null,
    qcNote: cleanText(scene.qcNote, 2000),
    createdAt: cleanDate(scene.createdAt, now),
    updatedAt: now,
  };
}
function mergeFlowScene(cleaned, existing, now) {
  if (!existing) {
    return {
      ...cleaned,
      status: 'menunggu_generate',
      cloudRequest: null,
      clip: null,
      flowShareUrl: '',
      userNote: '',
      decisions: [],
      uploadedAt: null,
      approvedAt: null,
    };
  }
  return {
    ...cleaned,
    createdAt: existing.createdAt || cleaned.createdAt,
    status: FLOW_SCENE_STATUSES.includes(existing.status) ? existing.status : 'menunggu_generate',
    cloudRequest: cleanFlowCloudRequest(existing.cloudRequest),
    clip: existing.clip || null,
    flowShareUrl: cleanFlowShareUrl(existing.flowShareUrl),
    userNote: cleanText(existing.userNote, 2000),
    decisions: Array.isArray(existing.decisions) ? existing.decisions.slice(-100) : [],
    uploadedAt: cleanDate(existing.uploadedAt),
    approvedAt: cleanDate(existing.approvedAt),
    updatedAt: now,
  };
}
const flowSceneKey = (scene) => `${scene.episodeId}/${scene.id}`;
// Link Share Flow hanya metadata cadangan dari user. Tidak pernah di-fetch
// atau di-scrape backend; hanya host resmi Flow yang diterima.
function cleanFlowShareUrl(value) {
  const raw = cleanText(value, 500).trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return '';
    if (!['labs.google', 'flow.google'].includes(parsed.hostname)) return '';
    return parsed.toString();
  } catch { return ''; }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: { ...CORS, ...SECURITY } });
    if (url.pathname === '/health') return json({ ok: true });
    if (url.pathname === '/wake-version' && req.method === 'GET') return handleWakeVersion(req, env);
    if (url.pathname === '/login' && req.method === 'POST') return handleLogin(req, env);

    const session = await sessionOf(req, env);
    const kuro = await isKuro(req, env);

    if (url.pathname === '/logout' && req.method === 'POST') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      await env.TASKS_KV.delete(`session:${session.hash}`);
      await audit(env, { event: 'logout', ip: clientIp(req) });
      return json({ ok: true });
    }
    if (url.pathname === '/logout-all' && req.method === 'POST') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const listed = await env.TASKS_KV.list({ prefix: 'session:' });
      await Promise.all(listed.keys.map((key) => env.TASKS_KV.delete(key.name)));
      await audit(env, { event: 'logout_semua', ip: clientIp(req), count: listed.keys.length });
      return json({ ok: true, revoked: listed.keys.length });
    }
    if (url.pathname === '/channel-live' && req.method === 'GET') {
      return handleChannelLive(req, env, url, session);
    }
    if (url.pathname === '/tiktok/connect' && req.method === 'POST') {
      return handleTikTokConnect(req, env, session);
    }
    if (url.pathname === '/youtube/connect' && req.method === 'POST') {
      return handleYouTubeConnect(req, env, session);
    }
    if (url.pathname === '/facebook/connect' && req.method === 'POST') {
      return handleFacebookConnect(req, env, session, kuro);
    }
    if (url.pathname === '/youtube-queue' && req.method === 'GET') {
      return handleYouTubeQueue(req, env, url, session);
    }

    if (url.pathname === '/schedules' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const schedules = (await readSchedules(env))
        .sort((a, b) => new Date(a.runAt) - new Date(b.runAt));
      return json({ schedules });
    }
    if (url.pathname === '/schedules' && req.method === 'PUT') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const list = Array.isArray(body) ? body : body?.schedules;
      if (!Array.isArray(list) || list.length > 100) return json({ error: 'invalid schedules' }, 400);
      const now = new Date().toISOString();
      const schedules = list.map((item) => cleanSchedule(item, now));
      if (schedules.some((item) => !item)) return json({ error: 'invalid schedule item' }, 400);
      schedules.sort((a, b) => new Date(a.runAt) - new Date(b.runAt));
      await env.TASKS_KV.put('work-schedules', JSON.stringify(schedules));
      await audit(env, { event: 'schedule_sync', count: schedules.length });
      return json({ schedules });
    }
    const scheduleMatch = url.pathname.match(/^\/schedules\/(.+)$/);
    if (scheduleMatch && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const schedules = await readSchedules(env);
      const item = schedules.find((entry) => entry.id === decodeURIComponent(scheduleMatch[1]));
      if (!item) return json({ error: 'not found' }, 404);
      const before = item.status;
      if (SCHEDULE_STATUSES.includes(body.status)) item.status = body.status;
      if (typeof body.result === 'string') item.result = body.result.slice(0, 2000);
      item.updatedAt = new Date().toISOString();
      await env.TASKS_KV.put('work-schedules', JSON.stringify(schedules));
      await audit(env, { event: 'schedule_update', scheduleId: item.id, from: before, to: item.status });
      return json({ schedule: item });
    }

    if (url.pathname === '/activity' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      // Ringkasan label karakter: satu entri terbaru per employee,
      // hanya bila statusnya dikerjakan. Payload kecil untuk polling
      // dashboard yang sudah ada; entri selesai/revisi tidak ikut.
      if (url.searchParams.get('summary') === '1') {
        const latest = new Map();
        for (const entry of (await readActivity(env))
          .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))) {
          if (!latest.has(entry.employeeId)) latest.set(entry.employeeId, entry);
        }
        const summary = {};
        for (const [employeeId, entry] of latest) {
          if (entry.status !== 'dikerjakan') continue;
          summary[employeeId] = {
            title: cleanText(entry.title, 60), at: entry.at,
            scope: entry.scope, refId: entry.refId || '',
          };
        }
        return json({ summary });
      }
      const limitParam = Number(url.searchParams.get('limit'));
      const limit = Number.isFinite(limitParam) && limitParam > 0
        ? Math.min(Math.floor(limitParam), 200) : 100;
      const employeeId = cleanText(url.searchParams.get('employeeId'), 40).trim();
      const entries = (await readActivity(env))
        .filter((entry) => !employeeId || entry.employeeId === employeeId)
        .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))
        .slice(0, limit);
      return json({ entries });
    }
    if (url.pathname === '/activity' && req.method === 'POST') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const entry = await appendActivity(env, body);
      if (!entry) return json({ error: 'invalid activity entry' }, 400);
      await audit(env, { event: 'activity_add', scope: entry.scope, refId: entry.refId, status: entry.status });
      return json({ entry }, 201);
    }
    if (url.pathname === '/batches' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const batches = (await readBatches(env))
        .sort((a, b) => new Date(a.airStart || 0) - new Date(b.airStart || 0));
      return json({ batches });
    }
    if (url.pathname === '/batches' && req.method === 'PUT') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const list = Array.isArray(body) ? body : body?.batches;
      if (!Array.isArray(list) || list.length > 24) return json({ error: 'invalid batches' }, 400);
      const now = new Date().toISOString();
      const batches = list.map((batch) => cleanBatch(batch, now));
      if (batches.some((batch) => !batch)) return json({ error: 'invalid batch item' }, 400);
      batches.sort((a, b) => new Date(a.airStart || 0) - new Date(b.airStart || 0));
      await writeBatches(env, batches);
      await audit(env, { event: 'batch_sync', count: batches.length });
      return json({ batches });
    }
    if (url.pathname === '/batches' && req.method === 'POST') {
      // Tambah satu batch (mis. placeholder periode berikutnya) tanpa
      // mengganti seluruh daftar, supaya riwayat dan keputusan live tidak
      // mundur oleh sinkronisasi seed lama. Idempoten per id.
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const now = new Date().toISOString();
      const batch = cleanBatch(body?.batch || body, now);
      if (!batch) return json({ error: 'invalid batch item' }, 400);
      const batches = await readBatches(env);
      const existing = batches.find((item) => item.id === batch.id);
      if (existing) return json({ batch: existing, created: false });
      if (batches.length >= 24) return json({ error: 'batch_limit' }, 409);
      batches.push(batch);
      batches.sort((a, b) => new Date(a.airStart || 0) - new Date(b.airStart || 0));
      await writeBatches(env, batches);
      await audit(env, { event: 'batch_add', batchId: batch.id, count: batches.length });
      return json({ batch, created: true }, 201);
    }
    const videoDecision = url.pathname.match(/^\/batches\/(.+)\/videos\/(.+)\/(approve|revise)$/);
    if (videoDecision && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const batches = await readBatches(env);
      const batch = batches.find((item) => item.id === decodeURIComponent(videoDecision[1]));
      const video = batch?.videos.find((item) => item.id === decodeURIComponent(videoDecision[2]));
      if (!batch || !video) return json({ error: 'not found' }, 404);
      if (video.status !== 'menunggu_konfirmasi') {
        return json({ error: 'not_pending_confirmation', status: video.status }, 409);
      }
      const now = new Date().toISOString();
      if (videoDecision[3] === 'approve') {
        video.status = 'selesai';
        video.approvedAt = now;
        video.revisionNote = '';
      } else {
        const body = await req.json().catch(() => ({}));
        video.status = 'revisi';
        video.approvedAt = null;
        video.revisionNote = cleanText(body?.note, 2000);
        const stage = batch.stages.find((item) => item.key === 'konfirmasi');
        if (stage) { stage.status = 'revisi'; stage.updatedAt = now; }
        batch.stage = 'konfirmasi';
      }
      video.updatedAt = now;
      if (batch.videos.length && batch.videos.every((item) => item.approvedAt)) {
        const confirmStage = batch.stages.find((item) => item.key === 'konfirmasi');
        if (confirmStage) { confirmStage.status = 'selesai'; confirmStage.updatedAt = now; }
        const scheduleStage = batch.stages.find((item) => item.key === 'penjadwalan');
        if (scheduleStage && scheduleStage.status === 'menunggu') scheduleStage.updatedAt = now;
        batch.stage = 'penjadwalan';
        batch.notify = false;
      }
      batch.updatedAt = now;
      await writeBatches(env, batches);
      await audit(env, {
        event: videoDecision[3] === 'approve' ? 'video_disetujui' : 'video_revisi',
        ip: clientIp(req), batchId: batch.id, videoId: video.id,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'batch', refId: batch.id,
        title: videoDecision[3] === 'approve'
          ? `Video ${video.code} disetujui`
          : `Revisi diminta untuk video ${video.code}`,
        detail: videoDecision[3] === 'approve'
          ? `${batch.label} · ${video.title || video.topic || ''}`.trim()
          : (video.revisionNote || `${batch.label} · ${video.title || video.topic || ''}`.trim()),
        status: videoDecision[3] === 'approve' ? 'selesai' : 'revisi',
      });
      await bumpWakeVersion(env);
      return json({ batch, video });
    }
    const batchMatch = url.pathname.match(/^\/batches\/(.+)$/);
    if (batchMatch && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'invalid patch' }, 400);
      const batches = await readBatches(env);
      const batch = batches.find((item) => item.id === decodeURIComponent(batchMatch[1]));
      if (!batch) return json({ error: 'not found' }, 404);
      const now = new Date().toISOString();
      if (STAGE_KEYS.includes(body.stage)) batch.stage = body.stage;
      if (typeof body.notify === 'boolean') batch.notify = body.notify;
      if (Array.isArray(body.stages)) {
        for (const patch of body.stages) {
          const stage = batch.stages.find((item) => item.key === patch?.key);
          if (!stage) continue;
          if (BATCH_STATUSES.includes(patch.status)) stage.status = patch.status;
          if (typeof patch.note === 'string') stage.note = patch.note.slice(0, 1000);
          if (typeof patch.label === 'string') stage.label = patch.label.slice(0, 80);
          stage.updatedAt = now;
        }
      }
      if (Array.isArray(body.videos)) {
        for (const patch of body.videos) {
          const existing = batch.videos.find((item) => item.id === patch?.id);
          if (existing) {
            const merged = cleanVideo({ ...existing, ...patch }, now);
            if (merged) Object.assign(existing, merged, { updatedAt: now });
          } else {
            const created = cleanVideo(patch, now);
            if (created) batch.videos.push(created);
          }
        }
      }
      batch.updatedAt = now;
      await writeBatches(env, batches);
      await audit(env, { event: 'batch_update', batchId: batch.id, stage: batch.stage });
      return json({ batch });
    }
    if (url.pathname === '/longform' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const episodes = (await readLongform(env))
        .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
      return json({ episodes });
    }
    if (url.pathname === '/longform' && req.method === 'PUT') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const list = Array.isArray(body) ? body : body?.episodes;
      if (!Array.isArray(list) || list.length > 24) return json({ error: 'invalid longform episodes' }, 400);
      const now = new Date().toISOString();
      const episodes = list.map((episode) => cleanLongformEpisode(episode, now));
      if (episodes.some((episode) => !episode)) return json({ error: 'invalid longform episode item' }, 400);
      if (new Set(episodes.map((episode) => episode.id)).size !== episodes.length) {
        return json({ error: 'duplicate longform episode id' }, 400);
      }
      await writeLongform(env, episodes);
      await audit(env, { event: 'longform_sync', count: episodes.length });
      return json({ episodes });
    }
    const gateDecision = url.pathname.match(/^\/longform\/(.+)\/gates\/([a-z_]+)\/(approve|revise)$/);
    if (gateDecision && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      if (!LONGFORM_GATE_KEYS.includes(gateDecision[2])) return json({ error: 'not found' }, 404);
      const episodes = await readLongform(env);
      const episode = episodes.find((item) => item.id === decodeURIComponent(gateDecision[1]));
      const stage = episode?.stages.find((item) => item.key === gateDecision[2]);
      if (!episode || !stage) return json({ error: 'not found' }, 404);
      if (stage.status !== 'menunggu_konfirmasi') {
        return json({ error: 'not_pending_confirmation', status: stage.status }, 409);
      }
      const body = await req.json().catch(() => ({}));
      const note = cleanText(body?.note, 2000);
      const now = new Date().toISOString();
      const approve = gateDecision[3] === 'approve';
      stage.decisions = [...(stage.decisions || []), {
        decision: gateDecision[3], note, at: now,
      }].slice(-20);
      if (approve) {
        stage.status = 'selesai';
        stage.approvedAt = now;
        stage.revisionNote = '';
        const nextKey = LONGFORM_STAGE_KEYS[LONGFORM_STAGE_KEYS.indexOf(stage.key) + 1];
        const next = episode.stages.find((item) => item.key === nextKey);
        if (next) {
          episode.stage = next.key;
          if (next.status === 'menunggu') next.status = 'dikerjakan';
          next.updatedAt = now;
        }
      } else {
        stage.status = 'revisi';
        stage.approvedAt = null;
        stage.revisionNote = note;
        episode.stage = stage.key;
        const workKey = stage.key === 'persetujuan_gaya' ? 'tes_adegan' : 'produksi_bab';
        const work = episode.stages.find((item) => item.key === workKey);
        if (work && work.status === 'selesai') {
          work.status = 'revisi';
          work.updatedAt = now;
        }
      }
      stage.updatedAt = now;
      episode.notify = episode.stages.some(
        (item) => LONGFORM_GATE_KEYS.includes(item.key) && item.status === 'menunggu_konfirmasi',
      );
      episode.updatedAt = now;
      await writeLongform(env, episodes);
      await syncLongformTasksAfterGate(env, episode, stage, approve, note, now);
      await audit(env, {
        event: approve ? 'longform_gate_disetujui' : 'longform_gate_revisi',
        ip: clientIp(req), episodeId: episode.id, stageKey: stage.key,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: episode.id,
        title: approve
          ? `${stage.label} disetujui`
          : `Revisi diminta pada ${stage.label}`,
        detail: note || `${episode.code ? `${episode.code} · ` : ''}${episode.title}`,
        status: approve ? 'selesai' : 'revisi',
      });
      await bumpWakeVersion(env);
      return json({ episode, stage });
    }
    const longformMatch = url.pathname.match(/^\/longform\/(.+)$/);
    if (longformMatch && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'invalid patch' }, 400);
      const episodes = await readLongform(env);
      const episode = episodes.find((item) => item.id === decodeURIComponent(longformMatch[1]));
      if (!episode) return json({ error: 'not found' }, 404);
      const now = new Date().toISOString();
      if (typeof body.title === 'string' && body.title.trim()) episode.title = body.title.slice(0, 300);
      if (typeof body.code === 'string') episode.code = body.code.slice(0, 40);
      if (typeof body.targetDuration === 'string') episode.targetDuration = body.targetDuration.slice(0, 60);
      if (LONGFORM_STAGE_KEYS.includes(body.stage)) episode.stage = body.stage;
      if (typeof body.notify === 'boolean') episode.notify = body.notify;
      if (typeof body.note === 'string') episode.note = body.note.slice(0, 2000);
      if (body.airDate !== undefined) episode.airDate = cleanDate(body.airDate);
      if (Array.isArray(body.stages)) {
        for (const patch of body.stages) {
          const existing = episode.stages.find((item) => item.key === patch?.key);
          const merged = cleanLongformStage(
            existing ? { ...existing, ...patch, decisions: existing.decisions } : patch,
            now,
          );
          if (!merged) return json({ error: 'invalid longform stage item' }, 400);
          if (existing) Object.assign(existing, merged, { updatedAt: now });
          else episode.stages.push({ ...merged, updatedAt: now });
        }
        episode.stages.sort(
          (a, b) => LONGFORM_STAGE_KEYS.indexOf(a.key) - LONGFORM_STAGE_KEYS.indexOf(b.key),
        );
      }
      if (Array.isArray(body.chapters)) {
        for (const patch of body.chapters) {
          const existing = episode.chapters.find((item) => item.id === patch?.id);
          const merged = cleanLongformChapter(existing ? { ...existing, ...patch } : patch, now);
          if (!merged) return json({ error: 'invalid longform chapter item' }, 400);
          if (existing) Object.assign(existing, merged, { updatedAt: now });
          else episode.chapters.push({ ...merged, updatedAt: now });
        }
        if (episode.chapters.length > 40) return json({ error: 'too many longform chapters' }, 400);
      }
      episode.updatedAt = now;
      await writeLongform(env, episodes);
      await audit(env, { event: 'longform_update', episodeId: episode.id, stage: episode.stage });
      return json({ episode });
    }
    if (url.pathname === '/flow-scenes' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const episodeId = cleanText(url.searchParams.get('episodeId'), 80).trim();
      const scenes = (await readFlowScenes(env))
        .filter((scene) => !episodeId || scene.episodeId === episodeId)
        .sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
      return json({ scenes });
    }
    if (url.pathname === '/kuro/flow-scenes' && req.method === 'GET') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const episodeId = cleanText(url.searchParams.get('episodeId'), 80).trim();
      const scenes = (await readFlowScenes(env))
        .filter((scene) => !episodeId || scene.episodeId === episodeId)
        .sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
      return json({ scenes });
    }
    if (url.pathname === '/flow-scenes' && req.method === 'PUT') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const list = Array.isArray(body) ? body : body?.scenes;
      if (!Array.isArray(list) || list.length > 400) return json({ error: 'invalid flow scenes' }, 400);
      const now = new Date().toISOString();
      const cleaned = list.map((scene) => cleanFlowScene(scene, now));
      if (cleaned.some((scene) => !scene)) return json({ error: 'invalid flow scene item' }, 400);
      if (new Set(cleaned.map(flowSceneKey)).size !== cleaned.length) {
        return json({ error: 'duplicate flow scene id' }, 400);
      }
      const existing = await readFlowScenes(env);
      const byKey = new Map(existing.map((scene) => [flowSceneKey(scene), scene]));
      // Episode yang tidak ikut sinkronisasi dipertahankan; episode yang
      // ikut diganti daftarnya, tetapi status/klip/keputusan user per
      // adegan yang sama selalu dipertahankan.
      const touchedEpisodes = new Set(cleaned.map((scene) => scene.episodeId));
      const kept = existing.filter((scene) => !touchedEpisodes.has(scene.episodeId));
      const scenes = [
        ...kept,
        ...cleaned.map((scene) => mergeFlowScene(scene, byKey.get(flowSceneKey(scene)), now)),
      ].sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
      await writeFlowScenes(env, scenes);
      await audit(env, { event: 'flow_scenes_sync', count: cleaned.length });
      return json({ scenes: scenes.filter((scene) => touchedEpisodes.has(scene.episodeId)) });
    }
    const flowClipDownload = url.pathname.match(/^\/kuro\/flow-scenes\/([^/]+)\/([^/]+)\/clip$/);
    if (flowClipDownload && req.method === 'GET') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const scenes = await readFlowScenes(env);
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowClipDownload[1])
        && item.id === decodeURIComponent(flowClipDownload[2]));
      if (!scene?.clip?.key) return json({ error: 'not found' }, 404);
      const stored = await env.TASKS_KV.get(`attachment:${scene.clip.key}`, 'arrayBuffer');
      if (!stored) return json({ error: 'not found' }, 404);
      return new Response(stored, {
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(scene.clip.name || `${scene.id}.mp4`)}`,
          'Content-Length': String(stored.byteLength),
          ...CORS, ...SECURITY,
        },
      });
    }
    const flowUpload = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/upload$/);
    if (flowUpload && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const scenes = await readFlowScenes(env);
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowUpload[1])
        && item.id === decodeURIComponent(flowUpload[2]));
      if (!scene) return json({ error: 'not found' }, 404);
      const name = cleanAttachmentName(req.headers.get('X-File-Name') || '');
      const declaredType = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
      if (attachmentExtension(name) !== 'mp4' || declaredType !== 'video/mp4') {
        return json({
          error: 'clip_type_not_allowed',
          message: 'Klip adegan hanya boleh file MP4 hasil unduhan Google Flow.',
        }, 415);
      }
      const declared = Number(req.headers.get('Content-Length')) || 0;
      if (declared > PREVIEW_MAX_BYTES) return json({ error: 'clip_too_large', maxBytes: PREVIEW_MAX_BYTES }, 413);
      const bytes = await req.arrayBuffer();
      if (!bytes.byteLength) return json({ error: 'empty clip' }, 400);
      if (bytes.byteLength > PREVIEW_MAX_BYTES) return json({ error: 'clip_too_large', maxBytes: PREVIEW_MAX_BYTES }, 413);
      if (!attachmentBytesLookValid(bytes, 'mp4')) {
        return json({ error: 'clip_content_mismatch', message: 'Isi file bukan MP4 yang valid.' }, 415);
      }
      const now = new Date().toISOString();
      const key = `flow-${scene.episodeId}-${scene.id}-${Date.now()}`.slice(0, 120);
      const clip = {
        key, name, contentType: 'video/mp4', kind: 'video',
        size: bytes.byteLength, uploadedAt: now,
      };
      const oldKey = scene.clip?.key;
      await env.TASKS_KV.put(`attachment:${key}`, bytes);
      await env.TASKS_KV.put(`attachment-meta:${key}`, JSON.stringify(clip));
      scene.clip = clip;
      if (scene.cloudRequest && ['diminta', 'dikerjakan'].includes(scene.cloudRequest.status)) {
        scene.cloudRequest = { ...scene.cloudRequest, status: 'dibatalkan', finishedAt: now };
      }
      scene.status = 'terupload';
      scene.uploadedAt = now;
      scene.approvedAt = null;
      scene.decisions = [...(scene.decisions || []), { decision: 'upload', note: name, at: now }].slice(-100);
      scene.updatedAt = now;
      await writeFlowScenes(env, scenes);
      if (oldKey && oldKey !== key) {
        await env.TASKS_KV.delete(`attachment:${oldKey}`);
        await env.TASKS_KV.delete(`attachment-meta:${oldKey}`);
      }
      await audit(env, {
        event: 'flow_clip_upload', ip: clientIp(req),
        episodeId: scene.episodeId, sceneId: scene.id, size: bytes.byteLength,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: scene.episodeId,
        title: `Klip Flow terupload: ${scene.title}`.slice(0, 120),
        detail: `Adegan ${scene.id} menunggu QC dan keputusan Setujui / Minta generate ulang.`,
        status: 'menunggu_konfirmasi',
        attachments: [clip],
      });
      await bumpWakeVersion(env);
      return json({ scene });
    }
    const flowShareLink = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/share-link$/);
    if (flowShareLink && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const scenes = await readFlowScenes(env);
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowShareLink[1])
        && item.id === decodeURIComponent(flowShareLink[2]));
      if (!scene) return json({ error: 'not found' }, 404);
      const body = await req.json().catch(() => ({}));
      const shareUrl = cleanFlowShareUrl(body?.url);
      if (!shareUrl) {
        return json({
          error: 'invalid_share_url',
          message: 'Link Share harus URL https resmi Google Flow (labs.google atau flow.google).',
        }, 400);
      }
      const now = new Date().toISOString();
      scene.flowShareUrl = shareUrl;
      scene.updatedAt = now;
      await writeFlowScenes(env, scenes);
      await audit(env, {
        event: 'flow_share_link', ip: clientIp(req),
        episodeId: scene.episodeId, sceneId: scene.id,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: scene.episodeId,
        title: `Link Share Flow dicatat: ${scene.title}`.slice(0, 120),
        detail: 'Metadata cadangan saja; klip tetap perlu diupload agar bisa dirakit.',
        status: 'info',
      });
      await bumpWakeVersion(env);
      return json({ scene });
    }
    const flowDecision = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/(approve|regenerate)$/);
    if (flowDecision && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const scenes = await readFlowScenes(env);
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowDecision[1])
        && item.id === decodeURIComponent(flowDecision[2]));
      if (!scene) return json({ error: 'not found' }, 404);
      // Perintah cloud yang masih aktif tidak boleh ditimpa keputusan
      // Setujui/Minta generate ulang: status adegan akan bertabrakan
      // dengan generate yang sedang antre/berjalan.
      if (['diminta_cloud', 'dikerjakan_cloud'].includes(scene.status)
        || ['diminta', 'dikerjakan'].includes(scene.cloudRequest?.status)) {
        return json({
          error: 'cloud_request_active',
          message: 'Perintah generate cloud adegan ini masih aktif. Tunggu selesai atau batalkan perintahnya dulu sebelum Setujui / Minta generate ulang.',
        }, 409);
      }
      const body = await req.json().catch(() => ({}));
      const note = cleanText(body?.note, 2000);
      const approve = flowDecision[3] === 'approve';
      if (approve && !scene.clip) {
        return json({ error: 'no_clip', message: 'Upload klipnya dulu sebelum menyetujui adegan ini.' }, 409);
      }
      if (!approve && !note.trim()) {
        return json({ error: 'note_required', message: 'Tulis catatan generate ulangnya dulu.' }, 400);
      }
      const now = new Date().toISOString();
      scene.status = approve ? 'disetujui' : 'generate_ulang';
      if (!approve && scene.cloudRequest && !['diminta', 'dikerjakan'].includes(scene.cloudRequest.status)) {
        scene.cloudRequest = null;
      }
      scene.approvedAt = approve ? now : null;
      scene.userNote = approve ? scene.userNote : note;
      scene.decisions = [...(scene.decisions || []), {
        decision: flowDecision[3], note, at: now,
      }].slice(-100);
      scene.updatedAt = now;
      await writeFlowScenes(env, scenes);
      await audit(env, {
        event: approve ? 'flow_scene_disetujui' : 'flow_scene_generate_ulang',
        ip: clientIp(req), episodeId: scene.episodeId, sceneId: scene.id,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: scene.episodeId,
        title: approve
          ? `Adegan Flow disetujui: ${scene.title}`.slice(0, 120)
          : `Generate ulang diminta: ${scene.title}`.slice(0, 120),
        detail: note || `Adegan ${scene.id}`,
        status: approve ? 'selesai' : 'revisi',
      });
      await bumpWakeVersion(env);
      return json({ scene });
    }

    const flowCloudBatch = url.pathname.match(/^\/flow-scenes\/([^/]+)\/generate-cloud-priority$/);
    if (flowCloudBatch && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const episodeId = decodeURIComponent(flowCloudBatch[1]);
      const scenes = await readFlowScenes(env);
      // Batch mengambil adegan menunggu berurutan order terkecil yang
      // belum ada klipnya, dalam batas kredit hari ini. Angka priority
      // lama tidak lagi menentukan urutan, supaya adegan awal tidak
      // dilompati adegan belakangan.
      const eligible = scenes
        .filter((scene) => scene.episodeId === episodeId
          && scene.status === 'menunggu_generate'
          && !scene.clip
          && !['diminta', 'dikerjakan'].includes(scene.cloudRequest?.status))
        .sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
      if (!eligible.length) {
        return json({
          error: 'no_eligible_scenes',
          message: 'Tidak ada adegan menunggu generate tanpa klip. Yang sudah diminta, terupload, atau disetujui tidak diperintah ulang.',
        }, 409);
      }
      const used = flowCloudCreditsUsedToday(scenes);
      const affordable = Math.floor((FLOW_CLOUD_DAILY_CREDIT_CAP - used) / FLOW_CLOUD_CREDIT_PER_SCENE);
      if (affordable <= 0) {
        return json({
          error: 'daily_credit_cap',
          message: `Batas perintah hari ini sudah ${used} dari ${FLOW_CLOUD_DAILY_CREDIT_CAP} kredit gratis. Tunggu kredit Flow refresh besok.`,
          creditsUsedToday: used, dailyCap: FLOW_CLOUD_DAILY_CREDIT_CAP,
        }, 409);
      }
      const chosen = eligible.slice(0, affordable);
      const now = new Date().toISOString();
      const batchId = `cloud-${Date.now()}`;
      for (const scene of chosen) {
        scene.cloudRequest = newFlowCloudRequest(now, batchId);
        scene.status = 'diminta_cloud';
        scene.decisions = [...(scene.decisions || []), {
          decision: 'cloud_request',
          note: `Batch adegan berikutnya berurutan via Kuro (cloud), estimasi ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit`,
          at: now,
          creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
        }].slice(-100);
        scene.updatedAt = now;
      }
      await writeFlowScenes(env, scenes);
      const creditEstimate = chosen.length * FLOW_CLOUD_CREDIT_PER_SCENE;
      await audit(env, {
        event: 'flow_cloud_batch_request', ip: clientIp(req), episodeId,
        sceneIds: chosen.map((scene) => scene.id), creditEstimate,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: episodeId,
        title: `Perintah generate cloud: ${chosen.length} adegan berikutnya`.slice(0, 120),
        detail: `Kuro diminta generate ${chosen.map((scene) => scene.title).join('; ')} di Google Flow dari browser cloud. Estimasi total ${creditEstimate} kredit gratis.`,
        status: 'dikerjakan',
      });
      await bumpWakeVersion(env);
      return json({
        scenes: chosen, creditEstimate,
        creditsUsedToday: used + creditEstimate,
        dailyCap: FLOW_CLOUD_DAILY_CREDIT_CAP,
        skippedForCredit: eligible.length - chosen.length,
      });
    }
    const flowCloudRequest = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/generate-cloud$/);
    if (flowCloudRequest && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const scenes = await readFlowScenes(env);
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowCloudRequest[1])
        && item.id === decodeURIComponent(flowCloudRequest[2]));
      if (!scene) return json({ error: 'not found' }, 404);
      if (!['menunggu_generate', 'generate_ulang'].includes(scene.status)) {
        return json({
          error: 'scene_not_requestable',
          message: 'Adegan ini tidak sedang menunggu generate, jadi perintah cloud tidak dibuat dobel.',
        }, 409);
      }
      const used = flowCloudCreditsUsedToday(scenes);
      if (used + FLOW_CLOUD_CREDIT_PER_SCENE > FLOW_CLOUD_DAILY_CREDIT_CAP) {
        return json({
          error: 'daily_credit_cap',
          message: `Batas perintah hari ini sudah ${used} dari ${FLOW_CLOUD_DAILY_CREDIT_CAP} kredit gratis. Tunggu kredit Flow refresh besok.`,
          creditsUsedToday: used, dailyCap: FLOW_CLOUD_DAILY_CREDIT_CAP,
        }, 409);
      }
      const now = new Date().toISOString();
      scene.cloudRequest = newFlowCloudRequest(now);
      scene.status = 'diminta_cloud';
      scene.decisions = [...(scene.decisions || []), {
        decision: 'cloud_request',
        note: `Generate via Kuro (cloud), estimasi ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit`,
        at: now,
        creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
      }].slice(-100);
      scene.updatedAt = now;
      await writeFlowScenes(env, scenes);
      await audit(env, {
        event: 'flow_cloud_request', ip: clientIp(req),
        episodeId: scene.episodeId, sceneId: scene.id,
        creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: scene.episodeId,
        title: `Perintah generate cloud: ${scene.title}`.slice(0, 120),
        detail: `Kuro diminta generate adegan ${scene.id} di Google Flow dari browser cloud. Estimasi ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit gratis.`,
        status: 'dikerjakan',
      });
      await bumpWakeVersion(env);
      return json({
        scene, creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
        creditsUsedToday: used + FLOW_CLOUD_CREDIT_PER_SCENE,
        dailyCap: FLOW_CLOUD_DAILY_CREDIT_CAP,
      });
    }
    const flowCloudCancel = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/generate-cloud\/cancel$/);
    if (flowCloudCancel && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const scenes = await readFlowScenes(env);
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowCloudCancel[1])
        && item.id === decodeURIComponent(flowCloudCancel[2]));
      if (!scene) return json({ error: 'not found' }, 404);
      if (scene.status !== 'diminta_cloud' || scene.cloudRequest?.status !== 'diminta') {
        return json({
          error: 'not_cancellable',
          message: 'Perintah ini sudah mulai dikerjakan Kuro atau tidak aktif, jadi tidak bisa dibatalkan dari dashboard.',
        }, 409);
      }
      const now = new Date().toISOString();
      scene.cloudRequest = { ...scene.cloudRequest, status: 'dibatalkan', finishedAt: now };
      scene.status = scene.clip ? 'generate_ulang' : 'menunggu_generate';
      scene.decisions = [...(scene.decisions || []), {
        decision: 'cloud_cancel', note: 'Perintah generate cloud dibatalkan user', at: now,
      }].slice(-100);
      scene.updatedAt = now;
      await writeFlowScenes(env, scenes);
      await audit(env, {
        event: 'flow_cloud_cancel', ip: clientIp(req),
        episodeId: scene.episodeId, sceneId: scene.id,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: scene.episodeId,
        title: `Perintah generate cloud dibatalkan: ${scene.title}`.slice(0, 120),
        detail: 'Dibatalkan sebelum Kuro mulai, kredit Flow tidak dipakai untuk adegan ini.',
        status: 'info',
      });
      await bumpWakeVersion(env);
      return json({ scene });
    }
    if (url.pathname === '/kuro/flow-generate-queue' && req.method === 'GET') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const scenes = (await readFlowScenes(env))
        .filter((scene) => ['diminta_cloud', 'dikerjakan_cloud'].includes(scene.status)
          && ['diminta', 'dikerjakan'].includes(scene.cloudRequest?.status))
        .sort((a, b) => String(a.cloudRequest.requestedAt).localeCompare(String(b.cloudRequest.requestedAt))
          || ((a.priority || 999) - (b.priority || 999)) || (a.order - b.order));
      return json({
        scenes,
        creditEstimate: scenes.reduce((total, scene) => total + (scene.cloudRequest.creditEstimate || 0), 0),
      });
    }
    const flowCloudKuro = url.pathname.match(/^\/kuro\/flow-scenes\/([^/]+)\/([^/]+)\/generate-cloud\/(start|fail|resume)$/);
    if (flowCloudKuro && req.method === 'POST') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const scenes = await readFlowScenes(env);
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowCloudKuro[1])
        && item.id === decodeURIComponent(flowCloudKuro[2]));
      if (!scene) return json({ error: 'not found' }, 404);
      const body = await req.json().catch(() => ({}));
      const note = cleanText(body?.note, 2000);
      const now = new Date().toISOString();
      if (flowCloudKuro[3] === 'start') {
        if (scene.status !== 'diminta_cloud' || scene.cloudRequest?.status !== 'diminta') {
          return json({ error: 'not_requested', message: 'Tidak ada perintah cloud aktif untuk adegan ini.' }, 409);
        }
        scene.cloudRequest = { ...scene.cloudRequest, status: 'dikerjakan', startedAt: now };
        scene.status = 'dikerjakan_cloud';
      } else if (flowCloudKuro[3] === 'resume') {
        // Pemulihan perintah yang terlanjur ditandai gagal oleh handler
        // tanpa akses live browser, padahal perintah user masih berlaku.
        // requestedAt dan creditEstimate dipertahankan supaya batas kredit
        // harian tidak terhitung dobel; hanya perintah gagal dari dashboard
        // yang belum punya klip yang boleh dipulihkan.
        if (scene.status !== 'menunggu_generate'
          || scene.cloudRequest?.status !== 'gagal'
          || scene.cloudRequest?.requestedBy !== 'dashboard'
          || scene.clip) {
          return json({
            error: 'not_resumable',
            message: 'Hanya perintah cloud gagal dari dashboard yang belum punya klip yang bisa dipulihkan.',
          }, 409);
        }
        scene.cloudRequest = {
          ...scene.cloudRequest, status: 'dikerjakan', startedAt: now,
          finishedAt: null, failureNote: '',
        };
        scene.status = 'dikerjakan_cloud';
        scene.decisions = [...(scene.decisions || []), {
          decision: 'cloud_resumed',
          note: note || 'Perintah cloud dipulihkan setelah terlanjur gagal oleh handler tanpa browser.',
          at: now,
        }].slice(-100);
      } else {
        if (!['diminta_cloud', 'dikerjakan_cloud'].includes(scene.status)
          || !['diminta', 'dikerjakan'].includes(scene.cloudRequest?.status)) {
          return json({ error: 'not_active', message: 'Tidak ada perintah cloud aktif untuk adegan ini.' }, 409);
        }
        if (!note.trim()) return json({ error: 'note_required', message: 'Tulis alasan gagalnya.' }, 400);
        scene.cloudRequest = {
          ...scene.cloudRequest, status: 'gagal', finishedAt: now, failureNote: note,
        };
        scene.status = scene.clip ? 'generate_ulang' : 'menunggu_generate';
        scene.decisions = [...(scene.decisions || []), {
          decision: 'cloud_failed', note, at: now,
        }].slice(-100);
      }
      scene.updatedAt = now;
      await writeFlowScenes(env, scenes);
      await audit(env, {
        event: flowCloudKuro[3] === 'start' ? 'flow_cloud_start'
          : flowCloudKuro[3] === 'resume' ? 'flow_cloud_resumed' : 'flow_cloud_failed',
        episodeId: scene.episodeId, sceneId: scene.id,
      });
      await appendActivity(env, {
        employeeId: 'animator', scope: 'longform', refId: scene.episodeId,
        title: flowCloudKuro[3] === 'start'
          ? `Generate cloud dimulai: ${scene.title}`.slice(0, 120)
          : flowCloudKuro[3] === 'resume'
            ? `Generate cloud dilanjutkan: ${scene.title}`.slice(0, 120)
            : `Generate cloud gagal: ${scene.title}`.slice(0, 120),
        detail: flowCloudKuro[3] === 'fail'
          ? note
          : `Kuro generate adegan ${scene.id} di Google Flow dari browser cloud, estimasi ${scene.cloudRequest.creditEstimate} kredit.`,
        status: flowCloudKuro[3] === 'fail' ? 'bermasalah' : 'dikerjakan',
      });
      return json({ scene });
    }
    const flowKuroUpload = url.pathname.match(/^\/kuro\/flow-scenes\/([^/]+)\/([^/]+)\/clip-upload$/);
    if (flowKuroUpload && req.method === 'POST') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const scenes = await readFlowScenes(env);
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowKuroUpload[1])
        && item.id === decodeURIComponent(flowKuroUpload[2]));
      if (!scene) return json({ error: 'not found' }, 404);
      if (!['diminta_cloud', 'dikerjakan_cloud'].includes(scene.status)
        || !['diminta', 'dikerjakan'].includes(scene.cloudRequest?.status)) {
        return json({
          error: 'not_requested',
          message: 'Klip cloud hanya diterima untuk adegan yang diperintah user dari dashboard.',
        }, 409);
      }
      const name = cleanAttachmentName(req.headers.get('X-File-Name') || `${scene.id}.mp4`);
      const declaredType = (req.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
      if (attachmentExtension(name) !== 'mp4' || declaredType !== 'video/mp4') {
        return json({ error: 'clip_type_not_allowed', message: 'Klip hasil generate cloud hanya boleh MP4.' }, 415);
      }
      const declared = Number(req.headers.get('Content-Length')) || 0;
      if (declared > PREVIEW_MAX_BYTES) return json({ error: 'clip_too_large', maxBytes: PREVIEW_MAX_BYTES }, 413);
      const bytes = await req.arrayBuffer();
      if (!bytes.byteLength) return json({ error: 'empty clip' }, 400);
      if (bytes.byteLength > PREVIEW_MAX_BYTES) return json({ error: 'clip_too_large', maxBytes: PREVIEW_MAX_BYTES }, 413);
      if (!attachmentBytesLookValid(bytes, 'mp4')) {
        return json({ error: 'clip_content_mismatch', message: 'Isi file bukan MP4 yang valid.' }, 415);
      }
      const now = new Date().toISOString();
      const key = `flow-${scene.episodeId}-${scene.id}-${Date.now()}`.slice(0, 120);
      const clip = {
        key, name, contentType: 'video/mp4', kind: 'video',
        size: bytes.byteLength, uploadedAt: now,
      };
      const oldKey = scene.clip?.key;
      await env.TASKS_KV.put(`attachment:${key}`, bytes);
      await env.TASKS_KV.put(`attachment-meta:${key}`, JSON.stringify(clip));
      scene.clip = clip;
      scene.cloudRequest = { ...scene.cloudRequest, status: 'selesai', finishedAt: now };
      scene.status = 'terupload';
      scene.uploadedAt = now;
      scene.approvedAt = null;
      scene.decisions = [...(scene.decisions || []), {
        decision: 'cloud_upload', note: name, at: now,
      }].slice(-100);
      scene.updatedAt = now;
      await writeFlowScenes(env, scenes);
      if (oldKey && oldKey !== key) {
        await env.TASKS_KV.delete(`attachment:${oldKey}`);
        await env.TASKS_KV.delete(`attachment-meta:${oldKey}`);
      }
      await audit(env, {
        event: 'flow_cloud_clip_upload', episodeId: scene.episodeId,
        sceneId: scene.id, size: bytes.byteLength,
      });
      await appendActivity(env, {
        employeeId: 'animator', scope: 'longform', refId: scene.episodeId,
        title: `Klip hasil generate cloud terupload: ${scene.title}`.slice(0, 120),
        detail: `Adegan ${scene.id} menunggu QC dan keputusan Setujui / Minta generate ulang.`,
        status: 'menunggu_konfirmasi',
        attachments: [clip],
      });
      return json({ scene });
    }
    const flowPatch = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)$/);
    if (flowPatch && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'invalid patch' }, 400);
      const scenes = await readFlowScenes(env);
      const index = scenes.findIndex((item) => item.episodeId === decodeURIComponent(flowPatch[1])
        && item.id === decodeURIComponent(flowPatch[2]));
      if (index < 0) return json({ error: 'not found' }, 404);
      const existing = scenes[index];
      const now = new Date().toISOString();
      const cleaned = cleanFlowScene({
        ...existing, ...body, id: existing.id, episodeId: existing.episodeId,
      }, now);
      if (!cleaned) return json({ error: 'invalid flow scene item' }, 400);
      // Kuro hanya boleh mengembalikan adegan ke menunggu_generate setelah
      // QC, misalnya prompt diperbaiki. Menyetujui tetap milik user.
      const merged = mergeFlowScene(cleaned, existing, now);
      if (body.status === 'menunggu_generate'
        && !['disetujui', 'diminta_cloud', 'dikerjakan_cloud'].includes(existing.status)) {
        merged.status = 'menunggu_generate';
        merged.cloudRequest = null;
      }
      scenes[index] = merged;
      await writeFlowScenes(env, scenes);
      await audit(env, { event: 'flow_scene_update', episodeId: merged.episodeId, sceneId: merged.id });
      return json({ scene: merged });
    }
    const attachmentMatch = url.pathname.match(/^\/attachments\/([A-Za-z0-9._-]{1,120})$/);
    if (attachmentMatch && ['PUT', 'GET', 'DELETE'].includes(req.method)) {
      return handleAttachment(req, env, attachmentMatch[1], session, kuro);
    }
    const previewMatch = url.pathname.match(/^\/preview\/([A-Za-z0-9._-]{1,120})$/);
    if (previewMatch && req.method === 'PUT') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const contentType = req.headers.get('Content-Type') || '';
      if (!contentType.includes('video/mp4')) return json({ error: 'expected video/mp4' }, 415);
      const declared = Number(req.headers.get('Content-Length')) || 0;
      if (declared > PREVIEW_MAX_BYTES) return json({ error: 'preview_too_large', maxBytes: PREVIEW_MAX_BYTES }, 413);
      const bytes = await req.arrayBuffer();
      if (!bytes.byteLength) return json({ error: 'empty preview' }, 400);
      if (bytes.byteLength > PREVIEW_MAX_BYTES) return json({ error: 'preview_too_large', maxBytes: PREVIEW_MAX_BYTES }, 413);
      if (!attachmentBytesLookValid(bytes, 'mp4')) {
        return json({ error: 'preview_content_mismatch', message: 'Isi file bukan MP4 yang valid.' }, 415);
      }
      await env.TASKS_KV.put(`preview:${previewMatch[1]}`, bytes);
      await audit(env, { event: 'preview_upload', previewKey: previewMatch[1], size: bytes.byteLength });
      return json({ ok: true, key: previewMatch[1], size: bytes.byteLength });
    }
    if (previewMatch && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const stored = await env.TASKS_KV.get(`preview:${previewMatch[1]}`, 'arrayBuffer');
      if (!stored) return json({ error: 'not found' }, 404);
      const total = stored.byteLength;
      const range = req.headers.get('Range') || '';
      const rangeMatch = range.match(/^bytes=(\d*)-(\d*)$/);
      const headers = {
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        ...CORS, ...SECURITY,
      };
      if (rangeMatch && (rangeMatch[1] !== '' || rangeMatch[2] !== '')) {
        let start;
        let end;
        if (rangeMatch[1] === '') {
          const suffix = Number(rangeMatch[2]);
          start = Math.max(0, total - suffix);
          end = total - 1;
        } else {
          start = Number(rangeMatch[1]);
          end = rangeMatch[2] === '' ? total - 1 : Math.min(Number(rangeMatch[2]), total - 1);
        }
        if (start > end || start >= total) {
          return new Response(null, {
            status: 416,
            headers: { ...headers, 'Content-Range': `bytes */${total}` },
          });
        }
        const slice = stored.slice(start, end + 1);
        return new Response(slice, {
          status: 206,
          headers: {
            ...headers,
            'Content-Length': String(slice.byteLength),
            'Content-Range': `bytes ${start}-${end}/${total}`,
          },
        });
      }
      return new Response(stored, {
        headers: { ...headers, 'Content-Length': String(total) },
      });
    }
    if (previewMatch && req.method === 'DELETE') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      await env.TASKS_KV.delete(`preview:${previewMatch[1]}`);
      await audit(env, { event: 'preview_delete', previewKey: previewMatch[1] });
      return json({ ok: true, key: previewMatch[1] });
    }
    if (url.pathname === '/audit' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const raw = await env.TASKS_KV.get('audit');
      const log = raw ? JSON.parse(raw) : [];
      return json({ audit: log.slice(-100).reverse() });
    }
    if (url.pathname === '/tasks' && req.method === 'GET') {
      if (!session && !kuro) return json({ error: 'unauthorized' }, 401);
      const episodes = await readLongform(env);
      const tasks = (await readTasks(env)).map((task) => annotateLongformTask(task, episodes));
      return json({ tasks });
    }
    if (url.pathname === '/tasks' && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const hourKey = `taskrate:${session.hash}:${new Date().toISOString().slice(0, 13)}`;
      const count = Number(await env.TASKS_KV.get(hourKey)) || 0;
      if (count >= TASK_LIMIT_PER_HOUR) return json({ error: 'rate_limited' }, 429);
      const body = await req.json().catch(() => null);
      if (!body?.id || !body?.title || !body?.employeeId) return json({ error: 'invalid task' }, 400);
      const text = `${body.title} ${body.instruction || ''}`.toLowerCase();
      const episodes = await readLongform(env);
      const linkedEpisode = matchLongformEpisode({
        employeeId: String(body.employeeId),
        title: String(body.title),
        instruction: String(body.instruction || ''),
        longformEpisodeId: typeof body.longformEpisodeId === 'string' ? body.longformEpisodeId : '',
      }, episodes);
      // Tugas terhubung episode keputusannya di gerbang Long-form saja,
      // jadi kata sensitif tidak lagi membuatnya menunggu persetujuan kedua.
      const sensitive = !linkedEpisode && SENSITIVE.some((word) => text.includes(word));
      const tasks = await readTasks(env);
      const task = {
        id: String(body.id), employeeId: String(body.employeeId),
        title: String(body.title).slice(0, 200),
        instruction: String(body.instruction || '').slice(0, 4000),
        priority: ['rendah', 'normal', 'tinggi'].includes(body.priority) ? body.priority : 'normal',
        status: sensitive ? 'persetujuan' : 'menunggu',
        sensitive,
        ...(linkedEpisode ? { longformEpisodeId: linkedEpisode.id, gateManaged: true } : {}),
        result: '',
        resultAttachments: [],
        createdBy: { ip: clientIp(req), ua: clientUa(req) },
        createdAt: body.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const existing = tasks.findIndex((t) => t.id === task.id);
      if (existing >= 0) tasks[existing] = { ...tasks[existing], ...task };
      else tasks.push(task);
      await writeTasks(env, tasks);
      await env.TASKS_KV.put(hourKey, String(count + 1), { expirationTtl: 3600 });
      await audit(env, {
        event: 'tugas_dibuat', ip: clientIp(req), taskId: task.id,
        employeeId: task.employeeId, sensitive,
      });
      await bumpWakeVersion(env);
      return json({ task }, 201);
    }

    const decisionMatch = url.pathname.match(/^\/tasks\/(.+)\/(approve|reject)$/);
    if (decisionMatch && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const tasks = await readTasks(env);
      const task = tasks.find((t) => t.id === decodeURIComponent(decisionMatch[1]));
      if (!task) return json({ error: 'not found' }, 404);
      const linkedEpisode = matchLongformEpisode(task, await readLongform(env));
      if (linkedEpisode) {
        return json({ error: 'gate_managed', longformEpisodeId: linkedEpisode.id }, 409);
      }
      if (task.status !== 'persetujuan') return json({ error: 'not_pending_approval', status: task.status }, 409);
      const approve = decisionMatch[2] === 'approve';
      task.status = approve ? 'menunggu' : 'gagal';
      if (approve) {
        task.approvedAt = new Date().toISOString();
        task.approvedBy = { ip: clientIp(req), ua: clientUa(req) };
        task.result = 'Disetujui dari dashboard, menunggu dikerjakan Kuro.';
      } else {
        task.result = 'Ditolak dari dashboard.';
      }
      task.updatedAt = new Date().toISOString();
      await writeTasks(env, tasks);
      await audit(env, {
        event: approve ? 'tugas_disetujui' : 'tugas_ditolak',
        ip: clientIp(req), taskId: task.id,
      });
      await bumpWakeVersion(env);
      return json({ task });
    }
    const match = url.pathname.match(/^\/tasks\/(.+)$/);
    if (match && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const tasks = await readTasks(env);
      const task = tasks.find((t) => t.id === decodeURIComponent(match[1]));
      if (!task) return json({ error: 'not found' }, 404);
      const before = task.status;
      if (typeof body.longformEpisodeId === 'string' && body.longformEpisodeId) {
        task.longformEpisodeId = body.longformEpisodeId.slice(0, 80);
        task.gateManaged = true;
      }
      const linkedEpisode = matchLongformEpisode(task, await readLongform(env));
      if (linkedEpisode) {
        task.longformEpisodeId = linkedEpisode.id;
        task.gateManaged = true;
      }
      if (['menunggu', 'dikerjakan', 'persetujuan', 'selesai', 'gagal'].includes(body.status)) {
        // Tugas terhubung episode tidak boleh kembali menunggu persetujuan
        // kedua; gerbang Long-form satu-satunya tempat keputusan.
        task.status = linkedEpisode && body.status === 'persetujuan' ? 'dikerjakan' : body.status;
      }
      if (typeof body.result === 'string') task.result = body.result.slice(0, 8000);
      if (body.resultAttachments !== undefined || body.resultAttachment !== undefined) {
        const list = body.resultAttachments !== undefined
          ? body.resultAttachments
          : (body.resultAttachment ? [body.resultAttachment] : []);
        const attachments = cleanAttachments(list);
        if (!attachments) return json({ error: 'invalid resultAttachments' }, 400);
        task.resultAttachments = attachments;
      }
      task.updatedAt = new Date().toISOString();
      await writeTasks(env, tasks);
      if (task.status !== before) {
        await audit(env, { event: 'status_berubah', taskId: task.id, from: before, to: task.status });
      }
      return json({ task });
    }
    return json({ error: 'not found' }, 404);
  },
};
