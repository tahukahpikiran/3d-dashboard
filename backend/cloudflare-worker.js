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
// Jadwal kerja Kuro: GET /schedules (sesi dashboard atau KURO_TOKEN read-only) menampilkan jadwal
// kerja terjadwal (cek pra/pasca tayang dll) yang disinkronkan Kuro lewat
// PUT /schedules (KURO_TOKEN) dan diperbarui PATCH /schedules/:id.
//
// Papan produksi: GET /batches (sesi atau KURO_TOKEN read-only) menampilkan batch 5 hari dan tahapnya.
// Kuro menulis lewat PUT/PATCH /batches (KURO_TOKEN). Preview video final
// disimpan di KV 'preview:<key>' (PUT/DELETE KURO, GET sesi, maks 24MB,
// dihapus setelah batch terjadwal). Konfirmasi akhir video hanya sesi
// dashboard: POST /batches/:id/videos/:videoId/approve|revise.
//
// Papan produksi long-form: GET /longform (sesi atau KURO_TOKEN read-only) menampilkan episode dan
// tahapnya. Kuro menulis lewat PUT/PATCH /longform (KURO_TOKEN). Gerbang
// persetujuan gaya dan konfirmasi final hanya sesi dashboard:
// POST /longform/:id/gates/:stageKey/approve|revise. Lampiran tahap/bab
// memakai sistem attachments KV yang sama.
//
// Log proses live: GET /activity (sesi atau KURO_TOKEN read-only) menampilkan entri terbaru dulu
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
//
// Konkurensi + gerbang server-owned:
//   Koleksi tasks, work-schedules, production-batches, longform-episodes,
//   flow-scenes, activity-log, dan audit ditulis lewat mutateCollection:
//   mutex per koleksi di satu isolate + kunci revisi terpisah
//   'rev:<koleksi>' + verifikasi ulang sebelum/sesudah tulis + retry
//   terbatas dengan re-read dan merge per item. KV tidak punya CAS
//   sejati, jadi ini bukan atomic (lihat catatan di COLLECTIONS).
//   Respons baca/tulis koleksi menyertakan revision; PUT sinkronisasi
//   boleh membawa baseRevision (body) atau If-Match (header) agar
//   payload basi digabung per id/updatedAt atau ditolak 409 bila
//   bertabrakan. Field keputusan user (approvedAt, revisionNote,
//   riwayat decisions, status gerbang persetujuan_gaya/konfirmasi_final,
//   keputusan konfirmasi batch/video, keputusan adegan Flow, status
//   persetujuan tugas sensitif, entri activity employeeId 'user')
//   hanya ditulis sesi dashboard; payload KURO_TOKEN untuk field itu
//   diabaikan dan nilai server dipertahankan. GET /batches, /longform,
//   /activity, dan /schedules bisa dibaca read-only oleh KURO_TOKEN
//   maupun sesi dashboard; tanpa auth tetap 401.
const CORS = {
  'Access-Control-Allow-Origin': 'https://tahukahpikiran.github.io',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-File-Name,If-None-Match',
  'Access-Control-Expose-Headers': 'ETag',
};
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', ...CORS, ...SECURITY },
});
// Respons koleksi ber-ETag revisi: polling frontend mengirim
// If-None-Match, Worker cukup membaca kunci rev (tanpa data koleksi)
// dan menjawab 304 bila tidak berubah. Hemat bacaan KV polling.
const jsonEtag = (data, etag) => new Response(JSON.stringify(data), {
  status: 200,
  headers: { 'Content-Type': 'application/json', ...CORS, ...SECURITY, ETag: etag },
});
const notModified = (etag) => new Response(null, {
  status: 304, headers: { ...CORS, ...SECURITY, ETag: etag },
});
const etagForRevisions = (parts) => `"${parts.map(([name, rev]) => `${name}:${rev}`).join('.')}"`;
function ifNoneMatchHits(req, etag) {
  const header = req.headers.get('If-None-Match') || '';
  return header.split(',').map((value) => value.trim().replace(/^W\//, '')).includes(etag);
}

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

// --- Konkurensi optimistis per koleksi KV -------------------------------
// KV gratis tidak punya CAS sejati dan bacanya eventually consistent,
// jadi pola ini BUKAN atomic dan tidak boleh diklaim atomic. Lapisan
// pertahanannya, dari yang paling kuat:
//   1. Mutex per koleksi di dalam satu isolate Worker: permintaan
//      bersamaan yang mendarat di isolate yang sama terserialisasi,
//      tidak ada read-modify-write yang saling menimpa.
//   2. Kunci revisi terpisah 'rev:<kunci koleksi>' berisi
//      {rev, token, hash, updatedAt}. Setiap penulisan koleksi
//      menaikkan rev dan mencatat hash isi yang ditulis.
//   3. Verifikasi ulang sebelum tulis (rev+hash masih sama seperti
//      saat dibaca) dan sesudah tulis (rev+hash adalah milik kita).
//      Bila berubah, mutator dijalankan ulang di atas data terbaru
//      (re-read + merge per item), maks 4 percobaan, lalu 409 jujur.
//   4. PUT sinkronisasi penuh boleh membawa baseRevision (body
//      baseRevision atau header If-Match). Bila basi, daftar digabung
//      per id: item yang hanya ada di server dipertahankan, item yang
//      sama dipilih dari updatedAt terbaru, dan updatedAt sama tetapi
//      isi berbeda menjadi 409, bukan tebakan.
// Sisa risiko yang tidak bisa ditutup di KV: penulis di isolate/colo
// lain yang menulis tepat di antara verifikasi terakhir dan put kita,
// atau bacaan verifikasi yang masih basi (eventual consistency),
// tetap bisa menimpa. Itu batas platform; penutup sejatinya butuh
// Durable Object/D1 yang sengaja tidak dipakai (tetap gratis).
const COLLECTIONS = {
  tasks: { key: 'tasks', limit: 200, idOf: (item) => item.id },
  schedules: { key: 'work-schedules', limit: 100, idOf: (item) => item.id },
  batches: { key: 'production-batches', limit: 24, idOf: (item) => item.id },
  longform: { key: 'longform-episodes', limit: 24, idOf: (item) => item.id },
  flowScenes: { key: 'flow-scenes', limit: 400, idOf: (item) => `${item.episodeId}/${item.id}` },
  flowAccounts: { key: 'flow-accounts', limit: 10, idOf: (item) => item.id },
  activity: { key: 'activity-log', limit: 500, idOf: (item) => item.id },
  audit: { key: 'audit', limit: 200, idOf: (item) => item.id || `${item.at}|${item.event}` },
};
const collectionLocks = new Map();
function withCollectionLock(name, fn) {
  const previous = collectionLocks.get(name) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const chained = previous.then(() => gate);
  collectionLocks.set(name, chained);
  return previous.then(fn).finally(() => {
    release();
    if (collectionLocks.get(name) === chained) collectionLocks.delete(name);
  });
}
function parseRevisionRecord(raw) {
  if (!raw) return { rev: 0, token: '', hash: '' };
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'number') return { rev: parsed, token: '', hash: '' };
    return {
      rev: Number(parsed?.rev) || 0,
      token: String(parsed?.token || ''),
      hash: String(parsed?.hash || ''),
    };
  } catch {
    return { rev: Number(raw) || 0, token: '', hash: '' };
  }
}
async function readCollectionRaw(env, name) {
  const { key } = COLLECTIONS[name];
  const [raw, revRaw] = await Promise.all([
    env.TASKS_KV.get(key),
    env.TASKS_KV.get(`rev:${key}`),
  ]);
  const list = raw ? JSON.parse(raw) : [];
  return {
    raw: raw || '',
    list: Array.isArray(list) ? list : [],
    revision: parseRevisionRecord(revRaw),
    hash: await sha256Hex(raw || ''),
  };
}
async function readCollection(env, name) {
  const { list, revision } = await readCollectionRaw(env, name);
  return { list, revision: revision.rev };
}
async function readRevision(env, name) {
  return parseRevisionRecord(await env.TASKS_KV.get(`rev:${COLLECTIONS[name].key}`));
}
async function readCollectionData(env, name) {
  const raw = await env.TASKS_KV.get(COLLECTIONS[name].key);
  const list = raw ? JSON.parse(raw) : [];
  return Array.isArray(list) ? list : [];
}
// Baca kondisional satu/beberapa koleksi untuk polling: baca kunci
// rev dulu; bila ETag klien cocok, data koleksi tidak dibaca sama
// sekali (304). Bila berubah, hanya data yang dibaca (rev tidak
// dibaca ulang). Urutan tulis data-lalu-rev membuat rev baru tidak
// mendahului datanya; klien tetap memaksa baca penuh berkala sebagai
// pengaman eventual consistency.
async function readCollectionsConditional(req, env, names) {
  const revisions = {};
  const parts = [];
  for (const name of names) {
    const revision = await readRevision(env, name);
    revisions[name] = revision.rev;
    parts.push([name, revision.rev]);
  }
  const etag = etagForRevisions(parts);
  if (ifNoneMatchHits(req, etag)) return { notModified: true, etag, revisions };
  const lists = {};
  for (const name of names) lists[name] = await readCollectionData(env, name);
  return { notModified: false, etag, revisions, lists };
}
// Bentuk kanonis daftar untuk deteksi tidak-berubah: updatedAt
// diabaikan karena sinkronisasi mencap ulang waktu walau isi sama.
function canonicalList(list) {
  return JSON.stringify(list, (key, value) => (key === 'updatedAt' ? undefined : value));
}
// Mutator harus murni dan bisa dijalankan ulang di atas data terbaru:
// terima draft (salinan daftar terbaru) + {revision, attempt}, kembalikan
// {list?, value?, changed?} atau {fail: [status, body]}. Mutator tidak
// boleh menulis KV sendiri (deadlock/efek dobel saat retry).
async function mutateCollection(env, name, mutator, maxAttempts = 4) {
  const config = COLLECTIONS[name];
  return withCollectionLock(name, async () => {
    let latestRevision = 0;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) {
        await new Promise((resolve) => { setTimeout(resolve, 10 + Math.random() * 30); });
      }
      const start = await readCollectionRaw(env, name);
      latestRevision = start.revision.rev;
      const draft = JSON.parse(JSON.stringify(start.list));
      const outcome = mutator(draft, { revision: start.revision.rev, attempt });
      if (outcome?.fail) {
        return { response: json(outcome.fail[1], outcome.fail[0]), revision: start.revision.rev };
      }
      if (outcome?.changed === false) {
        return { value: outcome.value, list: start.list, revision: start.revision.rev, changed: false };
      }
      const nextList = (outcome?.list || draft).slice(-config.limit);
      // Hemat tulis: isi sama (selain updatedAt yang dicap ulang
      // sinkronisasi) berarti tidak ada yang perlu ditulis; daftar
      // lama dengan updatedAt aslinya dipertahankan.
      if (canonicalList(nextList) === canonicalList(start.list)) {
        return { value: outcome?.value, list: start.list, revision: start.revision.rev, changed: false };
      }
      // Verifikasi sebelum tulis: ada penulis lain sejak kita membaca?
      // Cukup baca kunci rev (berisi rev+hash isi) bila catatan rev
      // lengkap; data lama tanpa rev lengkap diverifikasi penuh.
      if (start.revision.hash) {
        const before = await readRevision(env, name);
        latestRevision = before.rev;
        if (before.rev !== start.revision.rev || before.hash !== start.revision.hash) continue;
      } else {
        const before = await readCollectionRaw(env, name);
        latestRevision = before.revision.rev;
        if (before.revision.rev !== start.revision.rev || before.hash !== start.hash) continue;
      }
      const raw = JSON.stringify(nextList);
      const hash = await sha256Hex(raw);
      const token = [...crypto.getRandomValues(new Uint8Array(8))]
        .map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const newRevision = start.revision.rev + 1;
      await env.TASKS_KV.put(config.key, raw);
      await env.TASKS_KV.put(`rev:${config.key}`, JSON.stringify({
        rev: newRevision, token, hash, updatedAt: new Date().toISOString(),
      }));
      // Verifikasi sesudah tulis: rev+token+hash masih milik kita?
      // Kunci rev saja cukup, data tidak perlu dibaca ulang.
      const after = await readRevision(env, name);
      latestRevision = after.rev;
      if (after.rev !== newRevision || after.token !== token || after.hash !== hash) {
        continue;
      }
      return { value: outcome?.value, list: nextList, revision: newRevision, changed: true };
    }
    return {
      response: json({
        error: 'conflict',
        collection: name,
        revision: latestRevision,
        message: 'Data berubah bersamaan dan tidak bisa digabung aman. Baca ulang lalu coba lagi.',
      }, 409),
      revision: latestRevision,
    };
  });
}
// Gabung daftar sinkronisasi yang basi ke daftar server per id.
// Item server yang tidak ada di payload dipertahankan (bisa jadi
// tambahan bersamaan); item sama dipilih dari updatedAt terbaru.
function mergeIncomingList(serverList, incomingList, idOf) {
  const incomingById = new Map(incomingList.map((item) => [idOf(item), item]));
  const merged = [];
  const conflicts = [];
  const seen = new Set();
  const timeOf = (item) => new Date(item?.updatedAt || item?.at || 0).getTime() || 0;
  for (const serverItem of serverList) {
    const id = idOf(serverItem);
    seen.add(id);
    const incoming = incomingById.get(id);
    if (!incoming) { merged.push(serverItem); continue; }
    if (timeOf(incoming) > timeOf(serverItem)) merged.push(incoming);
    else if (timeOf(incoming) < timeOf(serverItem)) merged.push(serverItem);
    else if (JSON.stringify(incoming) === JSON.stringify(serverItem)) merged.push(serverItem);
    else conflicts.push(id);
  }
  for (const incoming of incomingList) {
    if (!seen.has(idOf(incoming))) merged.push(incoming);
  }
  return conflicts.length ? { conflicts } : { list: merged };
}
function parseBaseRevision(req, body) {
  const raw = body?.baseRevision ?? body?.revision
    ?? (req.headers.get('If-Match') || '').replace(/^W\//, '').replace(/"/g, '').replace(/^rev-/, '');
  if (raw === '' || raw == null) return null;
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

async function readTasks(env) {
  return (await readCollection(env, 'tasks')).list;
}
// Naikkan penanda perubahan di bawah mutex isolate + verifikasi ulang.
// Bila penulis lain menaikkan di antaranya, naikkan lagi dari nilai
// terbaru supaya kenaikan kita tidak hilang.
async function bumpWakeVersion(env) {
  return withCollectionLock('wake-version', async () => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = Number(await env.TASKS_KV.get('wake-version')) || 0;
      await env.TASKS_KV.put('wake-version', String(current + 1));
      const after = Number(await env.TASKS_KV.get('wake-version')) || 0;
      if (after === current + 1) return after;
    }
    return Number(await env.TASKS_KV.get('wake-version')) || 0;
  });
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
  const record = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    ...entry,
  };
  await mutateCollection(env, 'audit', (log) => {
    if (!log.some((item) => item.id === record.id)) log.push(record);
    return { value: record };
  });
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
  if (failRaw) await env.TASKS_KV.delete(failKey);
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
  return (await readCollection(env, 'schedules')).list;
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
  return (await readCollection(env, 'batches')).list;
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
// Gerbang server-owned batch: keputusan konfirmasi video hanya ditulis
// sesi dashboard (POST .../videos/:id/approve|revise). Payload token
// Kuro (PUT/POST/PATCH) tidak pernah membawa approvedAt/revisionNote;
// nilai server dipertahankan, item baru mulai kosong. Status pasca-
// gerbang (selesai/terjadwal/tayang) dan status revisi juga tidak bisa
// dimasuki dari keadaan pra-gerbang tanpa persetujuan server, supaya
// Kuro tidak bisa melompati konfirmasi user. Kuro tetap boleh meminta
// konfirmasi (menunggu_konfirmasi) dan melanjutkan video yang sudah
// disetujui server atau yang di server memang sudah pasca-gerbang
// (riwayat lama tidak dimundurkan).
const BATCH_POST_GATE_STATUSES = ['selesai', 'terjadwal', 'tayang'];
function guardBatchFromKuro(candidate, existing) {
  const existingVideos = new Map((existing?.videos || []).map((video) => [video.id, video]));
  for (const video of candidate.videos || []) {
    const before = existingVideos.get(video.id);
    video.approvedAt = before?.approvedAt || null;
    video.revisionNote = before?.revisionNote || '';
    const beforePostGate = before && BATCH_POST_GATE_STATUSES.includes(before.status);
    if (video.status === 'revisi' && before?.status !== 'revisi') {
      video.status = before?.status || 'menunggu';
    } else if (BATCH_POST_GATE_STATUSES.includes(video.status) && !video.approvedAt && !beforePostGate) {
      video.status = before?.status === 'revisi' ? 'revisi' : 'menunggu_konfirmasi';
    }
  }
  const existingStages = new Map((existing?.stages || []).map((stage) => [stage.key, stage]));
  const allApproved = (candidate.videos || []).length > 0
    && candidate.videos.every((video) => video.approvedAt);
  const anyRevision = (candidate.videos || []).some((video) => video.status === 'revisi');
  for (const stage of candidate.stages || []) {
    if (stage.key !== 'konfirmasi') continue;
    const before = existingStages.get('konfirmasi');
    if (stage.status === 'selesai' && before?.status !== 'selesai' && !allApproved) {
      stage.status = before?.status || 'menunggu';
    } else if (stage.status === 'revisi' && before?.status !== 'revisi' && !anyRevision) {
      stage.status = before?.status || 'menunggu';
    }
  }
  const stageIndex = STAGE_KEYS.indexOf(candidate.stage);
  const confirmIndex = STAGE_KEYS.indexOf('konfirmasi');
  const existingBeyondGate = existing && STAGE_KEYS.indexOf(existing.stage) > confirmIndex;
  if (stageIndex > confirmIndex && !allApproved && !existingBeyondGate) {
    candidate.stage = existing?.stage || 'konfirmasi';
  }
  return candidate;
}
function batchHasUserDecision(batch) {
  return (batch?.videos || []).some((video) => video.approvedAt || video.revisionNote || video.status === 'revisi')
    || (batch?.stages || []).some((stage) => stage.key === 'konfirmasi' && ['selesai', 'revisi'].includes(stage.status));
}

const LONGFORM_STAGE_KEYS = [
  'struktur', 'tes_adegan', 'persetujuan_gaya', 'produksi_bab', 'qc',
  'konfirmasi_final', 'penjadwalan', 'tayang', 'evaluasi',
];
const LONGFORM_GATE_KEYS = ['persetujuan_gaya', 'konfirmasi_final'];
async function readLongform(env) {
  return (await readCollection(env, 'longform')).list;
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
  const result = await mutateCollection(env, 'tasks', (tasks) => {
    let changed = false;
    for (const task of tasks) {
      const linked = matchLongformEpisode(task, [episode]);
      if (!linked || task.status === 'selesai') continue;
      // Idempoten saat retry konkurensi: tugas yang sudah disinkronkan
      // keputusan gerbang ini tidak ditulis ulang.
      if (task.longformEpisodeId === episode.id && task.gateManaged
        && task.status === 'dikerjakan' && task.updatedAt === now) continue;
      task.longformEpisodeId = episode.id;
      task.gateManaged = true;
      task.status = 'dikerjakan';
      task.result = approve
        ? `${stage.label} disetujui di gerbang Long-form. Produksi lanjut tanpa persetujuan kedua.`
        : `Revisi diminta pada ${stage.label} di gerbang Long-form.${note ? ` Catatan: ${note}` : ''}`;
      task.updatedAt = now;
      changed = true;
    }
    return changed ? { value: true } : { changed: false, value: false };
  });
  return Boolean(result.value);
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


// Gerbang server-owned long-form: keputusan persetujuan_gaya dan
// konfirmasi_final hanya ditulis sesi dashboard (POST .../gates/...).
// Payload token Kuro (PUT/PATCH) tidak pernah membawa approvedAt,
// revisionNote, atau riwayat decisions tahap mana pun; nilai server
// dipertahankan, episode baru mulai kosong. Status gerbang selesai/
// revisi tidak bisa dimasuki dari keadaan lain oleh Kuro, dan penunjuk
// tahap episode tidak bisa melompati gerbang yang belum disetujui
// server. Kuro tetap boleh meminta keputusan (menunggu_konfirmasi),
// mengerjakan tahap non-gerbang sampai selesai, dan melanjutkan
// episode yang di server memang sudah melewati gerbang.
function guardLongformFromKuro(candidate, existing) {
  const existingStages = new Map((existing?.stages || []).map((stage) => [stage.key, stage]));
  for (const stage of candidate.stages || []) {
    const before = existingStages.get(stage.key);
    stage.approvedAt = before?.approvedAt || null;
    stage.revisionNote = before?.revisionNote || '';
    stage.decisions = Array.isArray(before?.decisions) ? before.decisions : [];
    if (LONGFORM_GATE_KEYS.includes(stage.key)
      && ['selesai', 'revisi'].includes(stage.status)
      && before?.status !== stage.status) {
      stage.status = before?.status || 'menunggu';
    }
  }
  const candidateIndex = LONGFORM_STAGE_KEYS.indexOf(candidate.stage);
  const existingIndex = existing ? LONGFORM_STAGE_KEYS.indexOf(existing.stage) : -1;
  for (const gateKey of LONGFORM_GATE_KEYS) {
    const gateIndex = LONGFORM_STAGE_KEYS.indexOf(gateKey);
    if (candidateIndex <= gateIndex || existingIndex > gateIndex) continue;
    const gate = (candidate.stages || []).find((stage) => stage.key === gateKey);
    const gateApproved = Boolean(gate?.approvedAt) || gate?.status === 'selesai';
    if (!gateApproved) {
      candidate.stage = existing?.stage || gateKey;
      break;
    }
  }
  return candidate;
}
function longformHasUserDecision(episode) {
  return (episode?.stages || []).some((stage) => stage.approvedAt || stage.revisionNote
    || (Array.isArray(stage.decisions) && stage.decisions.length > 0));
}

const ACTIVITY_SCOPES = ['longform', 'batch', 'task', 'schedule', 'system'];
const ACTIVITY_STATUSES = ['dikerjakan', 'selesai', 'menunggu_konfirmasi', 'revisi', 'bermasalah', 'info'];
const ACTIVITY_LIMIT = 500;
async function readActivity(env) {
  return (await readCollection(env, 'activity')).list;
}
function cleanActivityEntry(entry, now) {
  if (!entry || typeof entry !== 'object') return null;
  const title = cleanText(entry.title, 120).trim();
  if (!title) return null;
  if (!ACTIVITY_SCOPES.includes(entry.scope)) return null;
  if (!ACTIVITY_STATUSES.includes(entry.status)) return null;
  const employeeId = cleanText(entry.employeeId, 40).trim();
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(employeeId)) return null;
  // Pekerjaan sistem (deploy, audit, perbaikan dashboard) bukan
  // pekerjaan employee konten: scope 'system' hanya boleh dicatat
  // sebagai employeeId 'system' agar tidak mewarnai status/label
  // employee mana pun (kasus log Laras 21 Des 2026).
  if (entry.scope === 'system' && employeeId !== 'system') return null;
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
// Entri employeeId 'user' adalah catatan keputusan user dan hanya
// boleh dibuat handler sesi dashboard di dalam Worker ini. Jalur
// eksternal token Kuro tidak boleh memalsukannya.
function activitySummaryOf(list) {
  const latest = new Map();
  for (const entry of [...list].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))) {
    if (!latest.has(entry.employeeId)) latest.set(entry.employeeId, entry);
  }
  const summary = {};
  for (const [employeeId, entry] of latest) {
    if (entry.status !== 'dikerjakan' || entry.scope === 'system') continue;
    summary[employeeId] = {
      title: cleanText(entry.title, 60), at: entry.at,
      scope: entry.scope, refId: entry.refId || '',
    };
  }
  return summary;
}
async function appendActivity(env, entry, { fromUser = false } = {}) {
  const now = new Date().toISOString();
  const cleaned = cleanActivityEntry(entry, now);
  if (!cleaned) return null;
  if (cleaned.employeeId === 'user' && !fromUser) return null;
  const result = await mutateCollection(env, 'activity', (list) => {
    if (list.some((item) => item.id === cleaned.id)) return { changed: false, value: cleaned };
    // Hemat tulis: entri identik berurutan dalam 2 menit adalah
    // duplikat retry, bukan kejadian baru; satu entri cukup.
    const duplicate = list.some((item) => item.employeeId === cleaned.employeeId
      && item.scope === cleaned.scope && item.refId === cleaned.refId
      && item.title === cleaned.title && item.detail === cleaned.detail
      && item.status === cleaned.status
      && Math.abs(new Date(cleaned.at) - new Date(item.at || 0)) < 120000);
    if (duplicate) return { changed: false, value: cleaned };
    list.push(cleaned);
    return { value: cleaned };
  });
  return result.response ? null : cleaned;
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
// Pool dua akun Google Flow milik user. Registry hanya label dan jatah,
// tanpa email dan tanpa kredensial. Kredit antar-akun tidak bisa
// digabung; dashboard membagi adegan ke akun yang masih berjatah.
// Kredit bulanan AI Plus adalah cadangan: batch rutin dan perintah
// per adegan biasa hanya memakai jatah harian, cadangan hanya lewat
// perintah eksplisit creditSource 'bulanan_plus'.
const FLOW_ACCOUNTS = [
  { id: 'channel', label: 'Akun channel', plan: 'Gratis', dailyCap: 50, monthlyReserve: 0, defaultConnected: true },
  { id: 'ai-plus', label: 'Akun AI Plus', plan: 'AI Plus', dailyCap: 50, monthlyReserve: 200, defaultConnected: false },
];
const FLOW_DEFAULT_ACCOUNT_ID = 'channel';
const flowAccountById = (id) => FLOW_ACCOUNTS.find((a) => a.id === id) || FLOW_ACCOUNTS[0];
const normalizeFlowAccountId = (id) => (FLOW_ACCOUNTS.some((a) => a.id === id) ? id : FLOW_DEFAULT_ACCOUNT_ID);
const normalizeFlowCreditSource = (v) => (v === 'bulanan_plus' ? 'bulanan_plus' : 'harian');
function flowAccountsStateFromList(list) {
  const byId = new Map((list || []).map((item) => [item.id, item]));
  return FLOW_ACCOUNTS.map((account) => ({
    ...account,
    connected: byId.has(account.id) ? Boolean(byId.get(account.id).connected) : account.defaultConnected,
    connectedAt: byId.get(account.id)?.connectedAt || null,
  }));
}
async function readFlowAccountsState(env) {
  const { list } = await readCollection(env, 'flowAccounts');
  return flowAccountsStateFromList(list);
}
function flowAccountsUsage(scenes, accountsState, now = new Date()) {
  return accountsState.map((account) => {
    const usedToday = flowCloudCreditsUsedToday(scenes, now, account.id);
    const reserveUsed = account.monthlyReserve ? flowReserveCreditsUsedThisMonth(scenes, now) : 0;
    return {
      id: account.id, label: account.label, plan: account.plan,
      connected: account.connected, connectedAt: account.connectedAt,
      dailyCap: account.dailyCap, creditsUsedToday: usedToday,
      remainingToday: Math.max(0, account.dailyCap - usedToday),
      monthlyReserve: account.monthlyReserve, reserveUsedThisMonth: reserveUsed,
      reserveRemaining: Math.max(0, account.monthlyReserve - reserveUsed),
    };
  });
}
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
    accountId: normalizeFlowAccountId(item.accountId),
    creditSource: normalizeFlowCreditSource(item.creditSource),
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
function flowCloudCreditsUsedToday(scenes, now = new Date(), accountId = null) {
  const today = flowWibDateKey(now);
  let total = 0;
  for (const scene of scenes || []) {
    const unmatched = [];
    const decisions = [...(scene?.decisions || [])]
      .sort((a, b) => String(a?.at || '').localeCompare(String(b?.at || '')));
    for (const item of decisions) {
      if (['cloud_request', 'cloud_rerouted'].includes(item?.decision)) unmatched.push(item);
      else if (item?.decision === 'cloud_cancel' && unmatched.length) unmatched.pop();
    }
    for (const item of unmatched) {
      if (normalizeFlowCreditSource(item.creditSource) === 'bulanan_plus') continue;
      if (accountId && normalizeFlowAccountId(item.accountId) !== accountId) continue;
      const at = new Date(item.at);
      if (!Number.isNaN(at.getTime()) && flowWibDateKey(at) === today) {
        total += Number(item.creditEstimate) || FLOW_CLOUD_CREDIT_PER_SCENE;
      }
    }
    const request = scene?.cloudRequest;
    if (!request?.requestedAt) continue;
    if (normalizeFlowCreditSource(request.creditSource) === 'bulanan_plus') continue;
    if (accountId && normalizeFlowAccountId(request.accountId) !== accountId) continue;
    const requested = new Date(request.requestedAt);
    if (Number.isNaN(requested.getTime())) continue;
    const requestedDay = flowWibDateKey(requested);
    // Perintah hari sebelumnya yang baru dieksekusi hari ini tetap
    // terhitung hari ini, termasuk setelah selesai/gagal: kreditnya
    // terpakai pada hari eksekusi, bukan hari perintah dibuat.
    const executedAt = new Date(request.startedAt || request.finishedAt || '');
    const executedToday = !Number.isNaN(executedAt.getTime()) && flowWibDateKey(executedAt) === today;
    const decisionCountedToday = unmatched.some((item) => {
      const at = new Date(item.at);
      return !Number.isNaN(at.getTime()) && flowWibDateKey(at) === today
        && normalizeFlowAccountId(item.accountId) === normalizeFlowAccountId(request.accountId);
    });
    if (requestedDay < today && request.status !== 'dibatalkan'
      && (['diminta', 'dikerjakan'].includes(request.status) || executedToday)
      && !decisionCountedToday) {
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
// Kredit cadangan bulanan AI Plus terpakai bulan ini (WIB), dari
// riwayat keputusan creditSource 'bulanan_plus' yang tidak dibatalkan.
function flowReserveCreditsUsedThisMonth(scenes, now = new Date()) {
  const month = flowWibDateKey(now).slice(0, 7);
  let total = 0;
  for (const scene of scenes || []) {
    const unmatched = [];
    const decisions = [...(scene?.decisions || [])]
      .sort((a, b) => String(a?.at || '').localeCompare(String(b?.at || '')));
    for (const item of decisions) {
      if (['cloud_request', 'cloud_rerouted'].includes(item?.decision)) unmatched.push(item);
      else if (item?.decision === 'cloud_cancel' && unmatched.length) unmatched.pop();
    }
    for (const item of unmatched) {
      if (normalizeFlowCreditSource(item.creditSource) !== 'bulanan_plus') continue;
      const at = new Date(item.at);
      if (!Number.isNaN(at.getTime()) && flowWibDateKey(at).slice(0, 7) === month) {
        total += Number(item.creditEstimate) || FLOW_CLOUD_CREDIT_PER_SCENE;
      }
    }
  }
  return total;
}
function newFlowCloudRequest(now, batchId = '', accountId = FLOW_DEFAULT_ACCOUNT_ID, creditSource = 'harian') {
  return {
    status: 'diminta',
    requestedAt: now,
    requestedBy: 'dashboard',
    creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
    model: 'Veo 3.1 Lite',
    durationSeconds: 8,
    accountId: normalizeFlowAccountId(accountId),
    creditSource: normalizeFlowCreditSource(creditSource),
    batchId,
    startedAt: null,
    finishedAt: null,
    failureNote: '',
  };
}
async function readFlowScenes(env) {
  return (await readCollection(env, 'flowScenes')).list;
}
// Adegan yang memuat keputusan/antrean user tidak boleh hilang hanya
// karena sinkronisasi Kuro tidak menyertakannya.
function flowSceneIsProtected(scene) {
  return Boolean(scene?.clip || scene?.approvedAt || scene?.uploadedAt || scene?.flowShareUrl
    || scene?.userNote
    || (Array.isArray(scene?.decisions) && scene.decisions.length > 0)
    || ['diminta', 'dikerjakan'].includes(scene?.cloudRequest?.status)
    || ['diminta_cloud', 'dikerjakan_cloud', 'terupload', 'disetujui', 'generate_ulang'].includes(scene?.status));
}
function cleanFlowDecision(item) {
  if (!item || !['approve', 'regenerate', 'upload', 'cloud_request', 'cloud_cancel', 'cloud_upload', 'cloud_failed', 'cloud_resumed', 'cloud_rerouted'].includes(item.decision)) return null;
  const credit = Number(item.creditEstimate);
  return {
    decision: item.decision,
    note: cleanText(item.note, 2000),
    at: cleanDate(item.at, new Date().toISOString()),
    ...(Number.isFinite(credit) && credit > 0
      ? { creditEstimate: Math.min(Math.floor(credit), FLOW_CLOUD_DAILY_CREDIT_CAP) }
      : {}),
    ...(item.accountId ? { accountId: normalizeFlowAccountId(item.accountId) } : {}),
    ...(item.creditSource ? { creditSource: normalizeFlowCreditSource(item.creditSource) } : {}),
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
    // updatedAt payload dipertahankan untuk perbandingan merge PUT
    // basi; pemanggil yang menulis sekarang menimpanya dengan now.
    updatedAt: cleanDate(scene.updatedAt, now),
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
      // Baca read-only: sesi dashboard atau token Kuro.
      if (!session && !kuro) return json({ error: 'unauthorized' }, 401);
      const read = await readCollectionsConditional(req, env, ['schedules']);
      if (read.notModified) return notModified(read.etag);
      const schedules = read.lists.schedules.sort((a, b) => new Date(a.runAt) - new Date(b.runAt));
      return jsonEtag({ schedules, revision: read.revisions.schedules }, read.etag);
    }
    if (url.pathname === '/schedules' && req.method === 'PUT') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const list = Array.isArray(body) ? body : body?.schedules;
      if (!Array.isArray(list) || list.length > 100) return json({ error: 'invalid schedules' }, 400);
      const now = new Date().toISOString();
      const cleaned = list.map((item) => cleanSchedule(item, now));
      if (cleaned.some((item) => !item)) return json({ error: 'invalid schedule item' }, 400);
      if (new Set(cleaned.map((item) => item.id)).size !== cleaned.length) {
        return json({ error: 'duplicate schedule id' }, 400);
      }
      const baseRevision = parseBaseRevision(req, body);
      const result = await mutateCollection(env, 'schedules', (current, { revision, attempt }) => {
        if (baseRevision != null && baseRevision > revision) {
          return { fail: [409, { error: 'conflict', collection: 'schedules', revision }] };
        }
        const incoming = JSON.parse(JSON.stringify(cleaned));
        let next = incoming;
        if (attempt > 0 || (baseRevision != null && baseRevision < revision)) {
          const merged = mergeIncomingList(current, incoming, COLLECTIONS.schedules.idOf);
          if (merged.conflicts) {
            return { fail: [409, { error: 'conflict', collection: 'schedules', conflicts: merged.conflicts, revision }] };
          }
          next = merged.list;
        }
        next = [...next].sort((a, b) => new Date(a.runAt) - new Date(b.runAt));
        return { list: next, value: next };
      });
      if (result.response) return result.response;
      return json({ schedules: result.value, revision: result.revision });
    }
    const scheduleMatch = url.pathname.match(/^\/schedules\/(.+)$/);
    if (scheduleMatch && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'schedules', (schedules) => {
        const item = schedules.find((entry) => entry.id === decodeURIComponent(scheduleMatch[1]));
        if (!item) return { fail: [404, { error: 'not found' }] };
        const before = item.status;
        if (SCHEDULE_STATUSES.includes(body.status)) item.status = body.status;
        if (typeof body.result === 'string') item.result = body.result.slice(0, 2000);
        item.updatedAt = now;
        return { value: { schedule: item, before } };
      });
      if (result.response) return result.response;
      const { schedule: item, before } = result.value;
      return json({ schedule: item, revision: result.revision });
    }

    if (url.pathname === '/activity' && req.method === 'GET') {
      // Baca read-only: sesi dashboard atau token Kuro.
      if (!session && !kuro) return json({ error: 'unauthorized' }, 401);
      // Ringkasan label karakter: satu entri terbaru per employee,
      // hanya bila statusnya dikerjakan. Payload kecil untuk polling
      // dashboard yang sudah ada; entri selesai/revisi tidak ikut.
      const read = await readCollectionsConditional(req, env, ['activity']);
      if (read.notModified) return notModified(read.etag);
      const list = read.lists.activity;
      const revision = read.revisions.activity;
      if (url.searchParams.get('summary') === '1') {
        return jsonEtag({ summary: activitySummaryOf(list), revision }, read.etag);
      }
      const limitParam = Number(url.searchParams.get('limit'));
      const limit = Number.isFinite(limitParam) && limitParam > 0
        ? Math.min(Math.floor(limitParam), 200) : 100;
      const employeeId = cleanText(url.searchParams.get('employeeId'), 40).trim();
      const entries = list
        .filter((entry) => !employeeId || entry.employeeId === employeeId)
        .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))
        .slice(0, limit);
      return jsonEtag({ entries, revision }, read.etag);
    }
    if (url.pathname === '/activity' && req.method === 'POST') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      if (body?.employeeId === 'user') {
        return json({ error: 'forbidden', message: 'Entri keputusan user hanya dibuat dari sesi dashboard.' }, 403);
      }
      const entry = await appendActivity(env, body);
      if (!entry) return json({ error: 'invalid activity entry' }, 400);
      return json({ entry }, 201);
    }
    if (url.pathname === '/batches' && req.method === 'GET') {
      // Baca read-only: sesi dashboard atau token Kuro.
      if (!session && !kuro) return json({ error: 'unauthorized' }, 401);
      const read = await readCollectionsConditional(req, env, ['batches']);
      if (read.notModified) return notModified(read.etag);
      const batches = read.lists.batches.sort((a, b) => new Date(a.airStart || 0) - new Date(b.airStart || 0));
      return jsonEtag({ batches, revision: read.revisions.batches }, read.etag);
    }
    if (url.pathname === '/batches' && req.method === 'PUT') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const list = Array.isArray(body) ? body : body?.batches;
      if (!Array.isArray(list) || list.length > 24) return json({ error: 'invalid batches' }, 400);
      const now = new Date().toISOString();
      const cleaned = list.map((batch) => cleanBatch(batch, now));
      if (cleaned.some((batch) => !batch)) return json({ error: 'invalid batch item' }, 400);
      if (new Set(cleaned.map((batch) => batch.id)).size !== cleaned.length) {
        return json({ error: 'duplicate batch id' }, 400);
      }
      const baseRevision = parseBaseRevision(req, body);
      const result = await mutateCollection(env, 'batches', (current, { revision, attempt }) => {
        if (baseRevision != null && baseRevision > revision) {
          return { fail: [409, { error: 'conflict', collection: 'batches', revision }] };
        }
        const currentById = new Map(current.map((batch) => [batch.id, batch]));
        const incoming = JSON.parse(JSON.stringify(cleaned))
          .map((batch) => guardBatchFromKuro(batch, currentById.get(batch.id)));
        let next;
        if (attempt > 0 || (baseRevision != null && baseRevision < revision)) {
          const merged = mergeIncomingList(current, incoming, COLLECTIONS.batches.idOf);
          if (merged.conflicts) {
            return { fail: [409, { error: 'conflict', collection: 'batches', conflicts: merged.conflicts, revision }] };
          }
          next = merged.list;
        } else {
          // Riwayat berkeputusan user tidak dihapus sinkronisasi yang
          // tidak menyertakannya.
          const incomingIds = new Set(incoming.map((batch) => batch.id));
          next = [...incoming, ...current.filter(
            (batch) => !incomingIds.has(batch.id) && batchHasUserDecision(batch),
          )];
        }
        next = [...next].sort((a, b) => new Date(a.airStart || 0) - new Date(b.airStart || 0));
        return { list: next, value: next };
      });
      if (result.response) return result.response;
      return json({ batches: result.value, revision: result.revision });
    }
    if (url.pathname === '/batches' && req.method === 'POST') {
      // Tambah satu batch (mis. placeholder periode berikutnya) tanpa
      // mengganti seluruh daftar, supaya riwayat dan keputusan live tidak
      // mundur oleh sinkronisasi seed lama. Idempoten per id.
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const now = new Date().toISOString();
      const cleaned = cleanBatch(body?.batch || body, now);
      if (!cleaned) return json({ error: 'invalid batch item' }, 400);
      const result = await mutateCollection(env, 'batches', (batches) => {
        const existing = batches.find((item) => item.id === cleaned.id);
        if (existing) return { changed: false, value: { batch: existing, created: false } };
        if (batches.length >= 24) return { fail: [409, { error: 'batch_limit' }] };
        const batch = guardBatchFromKuro(JSON.parse(JSON.stringify(cleaned)), null);
        batches.push(batch);
        batches.sort((a, b) => new Date(a.airStart || 0) - new Date(b.airStart || 0));
        return { value: { batch, created: true, count: batches.length } };
      });
      if (result.response) return result.response;
      if (!result.value.created) {
        return json({ batch: result.value.batch, created: false, revision: result.revision });
      }
      return json({ batch: result.value.batch, created: true, revision: result.revision }, 201);
    }
    const videoDecision = url.pathname.match(/^\/batches\/(.+)\/videos\/(.+)\/(approve|revise)$/);
    if (videoDecision && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const note = cleanText(body?.note, 2000);
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'batches', (batches, { attempt }) => {
        const batch = batches.find((item) => item.id === decodeURIComponent(videoDecision[1]));
        const video = batch?.videos.find((item) => item.id === decodeURIComponent(videoDecision[2]));
        if (!batch || !video) return { fail: [404, { error: 'not found' }] };
        // Retry konkurensi sesudah tulisan kita mendarat: keputusan yang
        // sama persis dianggap sudah diterapkan, bukan konflik baru.
        if (attempt > 0 && video.updatedAt === now
          && ((videoDecision[3] === 'approve' && video.approvedAt === now)
            || (videoDecision[3] === 'revise' && video.status === 'revisi' && video.revisionNote === note))) {
          return { changed: false, value: { batch, video } };
        }
        if (video.status !== 'menunggu_konfirmasi') {
          return { fail: [409, { error: 'not_pending_confirmation', status: video.status }] };
        }
        if (videoDecision[3] === 'approve') {
          video.status = 'selesai';
          video.approvedAt = now;
          video.revisionNote = '';
        } else {
          video.status = 'revisi';
          video.approvedAt = null;
          video.revisionNote = note;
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
        return { value: { batch, video } };
      });
      if (result.response) return result.response;
      const { batch, video } = result.value;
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
      }, { fromUser: true });
      await bumpWakeVersion(env);
      return json({ batch, video, revision: result.revision });
    }
    const batchMatch = url.pathname.match(/^\/batches\/(.+)$/);
    if (batchMatch && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'invalid patch' }, 400);
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'batches', (batches) => {
        const batch = batches.find((item) => item.id === decodeURIComponent(batchMatch[1]));
        if (!batch) return { fail: [404, { error: 'not found' }] };
        const before = JSON.parse(JSON.stringify(batch));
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
        // Keputusan konfirmasi user tidak bisa ditulis/dihapus Kuro.
        guardBatchFromKuro(batch, before);
        batch.updatedAt = now;
        return { value: batch };
      });
      if (result.response) return result.response;
      const batch = result.value;
      return json({ batch, revision: result.revision });
    }
    if (url.pathname === '/longform' && req.method === 'GET') {
      // Baca read-only: sesi dashboard atau token Kuro.
      if (!session && !kuro) return json({ error: 'unauthorized' }, 401);
      const read = await readCollectionsConditional(req, env, ['longform']);
      if (read.notModified) return notModified(read.etag);
      const episodes = read.lists.longform.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0));
      return jsonEtag({ episodes, revision: read.revisions.longform }, read.etag);
    }
    if (url.pathname === '/longform' && req.method === 'PUT') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      const list = Array.isArray(body) ? body : body?.episodes;
      if (!Array.isArray(list) || list.length > 24) return json({ error: 'invalid longform episodes' }, 400);
      const now = new Date().toISOString();
      const cleaned = list.map((episode) => cleanLongformEpisode(episode, now));
      if (cleaned.some((episode) => !episode)) return json({ error: 'invalid longform episode item' }, 400);
      if (new Set(cleaned.map((episode) => episode.id)).size !== cleaned.length) {
        return json({ error: 'duplicate longform episode id' }, 400);
      }
      const baseRevision = parseBaseRevision(req, body);
      const result = await mutateCollection(env, 'longform', (current, { revision, attempt }) => {
        if (baseRevision != null && baseRevision > revision) {
          return { fail: [409, { error: 'conflict', collection: 'longform', revision }] };
        }
        const currentById = new Map(current.map((episode) => [episode.id, episode]));
        const incoming = JSON.parse(JSON.stringify(cleaned))
          .map((episode) => guardLongformFromKuro(episode, currentById.get(episode.id)));
        let next;
        if (attempt > 0 || (baseRevision != null && baseRevision < revision)) {
          const merged = mergeIncomingList(current, incoming, COLLECTIONS.longform.idOf);
          if (merged.conflicts) {
            return { fail: [409, { error: 'conflict', collection: 'longform', conflicts: merged.conflicts, revision }] };
          }
          next = merged.list;
        } else {
          const incomingIds = new Set(incoming.map((episode) => episode.id));
          next = [...incoming, ...current.filter(
            (episode) => !incomingIds.has(episode.id) && longformHasUserDecision(episode),
          )];
        }
        return { list: next, value: next };
      });
      if (result.response) return result.response;
      return json({ episodes: result.value, revision: result.revision });
    }
    const gateDecision = url.pathname.match(/^\/longform\/(.+)\/gates\/([a-z_]+)\/(approve|revise)$/);
    if (gateDecision && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      if (!LONGFORM_GATE_KEYS.includes(gateDecision[2])) return json({ error: 'not found' }, 404);
      const body = await req.json().catch(() => ({}));
      const note = cleanText(body?.note, 2000);
      const now = new Date().toISOString();
      const approve = gateDecision[3] === 'approve';
      const result = await mutateCollection(env, 'longform', (episodes, { attempt }) => {
        const episode = episodes.find((item) => item.id === decodeURIComponent(gateDecision[1]));
        const stage = episode?.stages.find((item) => item.key === gateDecision[2]);
        if (!episode || !stage) return { fail: [404, { error: 'not found' }] };
        const lastDecision = (stage.decisions || [])[stage.decisions.length - 1];
        if (attempt > 0 && lastDecision?.at === now && lastDecision?.decision === gateDecision[3]) {
          return { changed: false, value: { episode, stage } };
        }
        if (stage.status !== 'menunggu_konfirmasi') {
          return { fail: [409, { error: 'not_pending_confirmation', status: stage.status }] };
        }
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
        return { value: { episode, stage } };
      });
      if (result.response) return result.response;
      const { episode, stage } = result.value;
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
      }, { fromUser: true });
      await bumpWakeVersion(env);
      return json({ episode, stage, revision: result.revision });
    }
    const longformMatch = url.pathname.match(/^\/longform\/(.+)$/);
    if (longformMatch && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'invalid patch' }, 400);
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'longform', (episodes) => {
        const episode = episodes.find((item) => item.id === decodeURIComponent(longformMatch[1]));
        if (!episode) return { fail: [404, { error: 'not found' }] };
        const before = JSON.parse(JSON.stringify(episode));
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
            if (!merged) return { fail: [400, { error: 'invalid longform stage item' }] };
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
            if (!merged) return { fail: [400, { error: 'invalid longform chapter item' }] };
            if (existing) Object.assign(existing, merged, { updatedAt: now });
            else episode.chapters.push({ ...merged, updatedAt: now });
          }
          if (episode.chapters.length > 40) return { fail: [400, { error: 'too many longform chapters' }] };
        }
        // Keputusan gerbang user tidak bisa ditulis/dihapus Kuro.
        guardLongformFromKuro(episode, before);
        episode.updatedAt = now;
        return { value: episode };
      });
      if (result.response) return result.response;
      const episode = result.value;
      return json({ episode, revision: result.revision });
    }
    if (url.pathname === '/flow-scenes' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const episodeId = cleanText(url.searchParams.get('episodeId'), 80).trim();
      const read = await readCollectionsConditional(req, env, ['flowScenes', 'flowAccounts']);
      if (read.notModified) return notModified(read.etag);
      const list = read.lists.flowScenes;
      const scenes = list
        .filter((scene) => !episodeId || scene.episodeId === episodeId)
        .sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
      const accounts = flowAccountsUsage(list, flowAccountsStateFromList(read.lists.flowAccounts));
      return jsonEtag({ scenes, accounts, revision: read.revisions.flowScenes }, read.etag);
    }
    if (url.pathname === '/kuro/flow-scenes' && req.method === 'GET') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const episodeId = cleanText(url.searchParams.get('episodeId'), 80).trim();
      const { list, revision } = await readCollection(env, 'flowScenes');
      const scenes = list
        .filter((scene) => !episodeId || scene.episodeId === episodeId)
        .sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
      const accounts = flowAccountsUsage(list, await readFlowAccountsState(env));
      return json({ scenes, accounts, revision });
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
      const touchedEpisodes = new Set(cleaned.map((scene) => scene.episodeId));
      const baseRevision = parseBaseRevision(req, body);
      const result = await mutateCollection(env, 'flowScenes', (existing, { revision, attempt }) => {
        if (baseRevision != null && baseRevision > revision) {
          return { fail: [409, { error: 'conflict', collection: 'flow-scenes', revision }] };
        }
        const byKey = new Map(existing.map((scene) => [flowSceneKey(scene), scene]));
        const mergeMode = attempt > 0 || (baseRevision != null && baseRevision < revision);
        // Status/klip/keputusan/antrean user per adegan yang sama selalu
        // dipertahankan dari server, bukan dari payload Kuro. Pada mode
        // merge, updatedAt payload dipakai apa adanya untuk memilih
        // pemenang per adegan; adegan payload yang menang lalu dicap now.
        const incoming = JSON.parse(JSON.stringify(cleaned))
          .map((scene) => mergeFlowScene(
            scene, byKey.get(flowSceneKey(scene)), mergeMode ? scene.updatedAt : now,
          ));
        let scenes;
        if (mergeMode) {
          const merged = mergeIncomingList(existing, incoming, COLLECTIONS.flowScenes.idOf);
          if (merged.conflicts) {
            return { fail: [409, { error: 'conflict', collection: 'flow-scenes', conflicts: merged.conflicts, revision }] };
          }
          const incomingSet = new Set(incoming);
          scenes = merged.list.map((scene) => (
            incomingSet.has(scene) ? { ...scene, updatedAt: now } : scene
          ));
        } else {
          // Episode yang tidak ikut sinkronisasi dipertahankan. Di
          // episode yang ikut, adegan berkeputusan/antrean user yang
          // tidak disertakan tetap dipertahankan; hanya adegan murni
          // menunggu tanpa riwayat yang bisa diganti daftarnya.
          const incomingKeys = new Set(incoming.map(flowSceneKey));
          const kept = existing.filter((scene) => !touchedEpisodes.has(scene.episodeId)
            || (!incomingKeys.has(flowSceneKey(scene)) && flowSceneIsProtected(scene)));
          scenes = [...kept, ...incoming.map((scene) => ({ ...scene, updatedAt: now }))];
        }
        scenes = [...scenes].sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
        return { list: scenes, value: scenes.filter((scene) => touchedEpisodes.has(scene.episodeId)) };
      });
      if (result.response) return result.response;
      return json({ scenes: result.value, revision: result.revision });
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
      await env.TASKS_KV.put(`attachment:${key}`, bytes);
      await env.TASKS_KV.put(`attachment-meta:${key}`, JSON.stringify(clip));
      const result = await mutateCollection(env, 'flowScenes', (current, { attempt }) => {
        const target = current.find((item) => item.episodeId === scene.episodeId && item.id === scene.id);
        if (!target) return { fail: [404, { error: 'not found' }] };
        if (attempt > 0 && target.clip?.key === key) {
          return { changed: false, value: { scene: target, oldKey: null } };
        }
        const oldKey = target.clip?.key;
        target.clip = clip;
        if (target.cloudRequest && ['diminta', 'dikerjakan'].includes(target.cloudRequest.status)) {
          target.cloudRequest = { ...target.cloudRequest, status: 'dibatalkan', finishedAt: now };
        }
        target.status = 'terupload';
        target.uploadedAt = now;
        target.approvedAt = null;
        target.decisions = [...(target.decisions || []), { decision: 'upload', note: name, at: now }].slice(-100);
        target.updatedAt = now;
        return { value: { scene: target, oldKey } };
      });
      if (result.response) {
        await env.TASKS_KV.delete(`attachment:${key}`);
        await env.TASKS_KV.delete(`attachment-meta:${key}`);
        return result.response;
      }
      const { scene: uploadedScene, oldKey } = result.value;
      if (oldKey && oldKey !== key) {
        await env.TASKS_KV.delete(`attachment:${oldKey}`);
        await env.TASKS_KV.delete(`attachment-meta:${oldKey}`);
      }
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: uploadedScene.episodeId,
        title: `Klip Flow terupload: ${uploadedScene.title}`.slice(0, 120),
        detail: `Adegan ${uploadedScene.id} menunggu QC dan keputusan Setujui / Minta generate ulang.`,
        status: 'menunggu_konfirmasi',
        attachments: [clip],
      }, { fromUser: true });
      await bumpWakeVersion(env);
      return json({ scene: uploadedScene, revision: result.revision });
    }
    const flowShareLink = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/share-link$/);
    if (flowShareLink && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const shareUrl = cleanFlowShareUrl(body?.url);
      if (!shareUrl) {
        return json({
          error: 'invalid_share_url',
          message: 'Link Share harus URL https resmi Google Flow (labs.google atau flow.google).',
        }, 400);
      }
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'flowScenes', (scenes) => {
        const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowShareLink[1])
          && item.id === decodeURIComponent(flowShareLink[2]));
        if (!scene) return { fail: [404, { error: 'not found' }] };
        scene.flowShareUrl = shareUrl;
        scene.updatedAt = now;
        return { value: scene };
      });
      if (result.response) return result.response;
      const scene = result.value;
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: scene.episodeId,
        title: `Link Share Flow dicatat: ${scene.title}`.slice(0, 120),
        detail: 'Metadata cadangan saja; klip tetap perlu diupload agar bisa dirakit.',
        status: 'info',
      }, { fromUser: true });
      await bumpWakeVersion(env);
      return json({ scene, revision: result.revision });
    }
    const flowDecision = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/(approve|regenerate)$/);
    if (flowDecision && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const note = cleanText(body?.note, 2000);
      const approve = flowDecision[3] === 'approve';
      if (!approve && !note.trim()) {
        return json({ error: 'note_required', message: 'Tulis catatan generate ulangnya dulu.' }, 400);
      }
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'flowScenes', (scenes, { attempt }) => {
        const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowDecision[1])
          && item.id === decodeURIComponent(flowDecision[2]));
        if (!scene) return { fail: [404, { error: 'not found' }] };
        const lastDecision = (scene.decisions || [])[scene.decisions.length - 1];
        if (attempt > 0 && lastDecision?.at === now && lastDecision?.decision === flowDecision[3]) {
          return { changed: false, value: scene };
        }
        // Perintah cloud yang masih aktif tidak boleh ditimpa keputusan
        // Setujui/Minta generate ulang: status adegan akan bertabrakan
        // dengan generate yang sedang antre/berjalan.
        if (['diminta_cloud', 'dikerjakan_cloud'].includes(scene.status)
          || ['diminta', 'dikerjakan'].includes(scene.cloudRequest?.status)) {
          return { fail: [409, {
            error: 'cloud_request_active',
            message: 'Perintah generate cloud adegan ini masih aktif. Tunggu selesai atau batalkan perintahnya dulu sebelum Setujui / Minta generate ulang.',
          }] };
        }
        if (approve && !scene.clip) {
          return { fail: [409, { error: 'no_clip', message: 'Upload klipnya dulu sebelum menyetujui adegan ini.' }] };
        }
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
        return { value: scene };
      });
      if (result.response) return result.response;
      const scene = result.value;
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
      }, { fromUser: true });
      await bumpWakeVersion(env);
      return json({ scene, revision: result.revision });
    }

    const flowCloudBatch = url.pathname.match(/^\/flow-scenes\/([^/]+)\/generate-cloud-priority$/);
    if (flowCloudBatch && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const episodeId = decodeURIComponent(flowCloudBatch[1]);
      const accountsState = await readFlowAccountsState(env);
      const now = new Date().toISOString();
      const batchId = `cloud-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const result = await mutateCollection(env, 'flowScenes', (scenes, { attempt }) => {
        if (attempt > 0) {
          const already = scenes.filter((scene) => scene.cloudRequest?.batchId === batchId);
          if (already.length) {
            return { changed: false, value: { chosen: already, used: flowCloudCreditsUsedToday(scenes) - already.length * FLOW_CLOUD_CREDIT_PER_SCENE, skipped: 0 } };
          }
        }
        // Batch mengambil adegan menunggu berurutan order terkecil yang
        // belum ada klipnya, dalam batas kredit hari ini (dihitung dari
        // riwayat keputusan di data terbaru). Angka priority lama tidak
        // lagi menentukan urutan, supaya adegan awal tidak dilompati.
        const eligible = scenes
          .filter((scene) => scene.episodeId === episodeId
            && scene.status === 'menunggu_generate'
            && !scene.clip
            && !['diminta', 'dikerjakan'].includes(scene.cloudRequest?.status))
          .sort((a, b) => (a.order - b.order) || String(a.id).localeCompare(String(b.id)));
        if (!eligible.length) {
          return { fail: [409, {
            error: 'no_eligible_scenes',
            message: 'Tidak ada adegan menunggu generate tanpa klip. Yang sudah diminta, terupload, atau disetujui tidak diperintah ulang.',
          }] };
        }
        // Pool dua akun: adegan urut diisi ke akun terhubung yang masih
        // berjatah harian, akun channel dulu lalu AI Plus. Kredit
        // bulanan Plus tidak dipakai batch rutin.
        const usage = flowAccountsUsage(scenes, accountsState);
        const slots = [];
        for (const account of usage.filter((a) => a.connected)) {
          const count = Math.floor(account.remainingToday / FLOW_CLOUD_CREDIT_PER_SCENE);
          for (let i = 0; i < count; i += 1) slots.push(account.id);
        }
        if (!slots.length) {
          return { fail: [409, {
            error: 'daily_credit_cap',
            message: 'Jatah perintah harian semua akun Flow terhubung sudah habis hari ini. Tunggu kredit Flow refresh besok, atau pakai cadangan bulanan AI Plus lewat perintah eksplisit per adegan.',
            accounts: usage,
          }] };
        }
        const chosen = eligible.slice(0, slots.length);
        chosen.forEach((scene, index) => {
          const accountId = slots[index];
          scene.cloudRequest = newFlowCloudRequest(now, batchId, accountId);
          scene.status = 'diminta_cloud';
          scene.decisions = [...(scene.decisions || []), {
            decision: 'cloud_request',
            note: `Batch adegan berikutnya berurutan via Kuro (cloud) di ${flowAccountById(accountId).label}, estimasi ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit harian`,
            at: now,
            creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
            accountId,
            creditSource: 'harian',
          }].slice(-100);
          scene.updatedAt = now;
        });
        return { value: { chosen, used: flowCloudCreditsUsedToday(scenes), skipped: eligible.length - chosen.length } };
      });
      if (result.response) return result.response;
      const { chosen, used, skipped } = result.value;
      const creditEstimate = chosen.length * FLOW_CLOUD_CREDIT_PER_SCENE;
      await audit(env, {
        event: 'flow_cloud_batch_request', ip: clientIp(req), episodeId,
        sceneIds: chosen.map((scene) => scene.id), creditEstimate,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: episodeId,
        title: `Perintah generate cloud: ${chosen.length} adegan berikutnya`.slice(0, 120),
        detail: `Kuro diminta generate ${chosen.map((scene) => `${scene.title} (${flowAccountById(scene.cloudRequest?.accountId).label})`).join('; ')} di Google Flow dari browser cloud. Estimasi total ${creditEstimate} kredit harian.`,
        status: 'dikerjakan',
      }, { fromUser: true });
      await bumpWakeVersion(env);
      return json({
        scenes: chosen, creditEstimate,
        allocations: chosen.map((scene) => ({
          sceneId: scene.id, accountId: normalizeFlowAccountId(scene.cloudRequest?.accountId),
        })),
        creditsUsedToday: used + creditEstimate,
        dailyCap: FLOW_CLOUD_DAILY_CREDIT_CAP,
        skippedForCredit: skipped,
        revision: result.revision,
      });
    }
    const flowCloudRequest = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/generate-cloud$/);
    if (flowCloudRequest && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const wantedAccountId = body?.accountId ? normalizeFlowAccountId(body.accountId) : null;
      const creditSource = normalizeFlowCreditSource(body?.creditSource);
      const accountsState = await readFlowAccountsState(env);
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'flowScenes', (scenes, { attempt }) => {
        const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowCloudRequest[1])
          && item.id === decodeURIComponent(flowCloudRequest[2]));
        if (!scene) return { fail: [404, { error: 'not found' }] };
        if (attempt > 0 && scene.cloudRequest?.requestedAt === now
          && scene.cloudRequest?.status === 'diminta') {
          return { changed: false, value: { scene, used: flowCloudCreditsUsedToday(scenes) - FLOW_CLOUD_CREDIT_PER_SCENE } };
        }
        if (!['menunggu_generate', 'generate_ulang'].includes(scene.status)) {
          return { fail: [409, {
            error: 'scene_not_requestable',
            message: 'Adegan ini tidak sedang menunggu generate, jadi perintah cloud tidak dibuat dobel.',
          }] };
        }
        const usage = flowAccountsUsage(scenes, accountsState);
        let account = null;
        if (creditSource === 'bulanan_plus') {
          // Cadangan bulanan hanya lewat perintah eksplisit ini.
          account = usage.find((a) => a.id === 'ai-plus' && a.connected) || null;
          if (!account) {
            return { fail: [409, { error: 'account_not_connected', message: 'Akun AI Plus belum terhubung, cadangan bulanannya belum bisa dipakai.', accounts: usage }] };
          }
          if (account.reserveRemaining < FLOW_CLOUD_CREDIT_PER_SCENE) {
            return { fail: [409, { error: 'reserve_exhausted', message: `Cadangan bulanan AI Plus tersisa ${account.reserveRemaining} kredit bulan ini.`, accounts: usage }] };
          }
        } else {
          const candidates = usage.filter((a) => a.connected
            && (!wantedAccountId || a.id === wantedAccountId)
            && a.remainingToday >= FLOW_CLOUD_CREDIT_PER_SCENE);
          account = candidates[0] || null;
          if (!account) {
            return { fail: [409, {
              error: 'daily_credit_cap',
              message: wantedAccountId
                ? `Jatah harian ${flowAccountById(wantedAccountId).label} sudah habis atau akunnya belum terhubung.`
                : 'Jatah harian semua akun Flow terhubung sudah habis hari ini. Tunggu refresh besok, atau pakai cadangan bulanan AI Plus lewat perintah eksplisit.',
              accounts: usage,
            }] };
          }
        }
        const used = flowCloudCreditsUsedToday(scenes, new Date(), account.id);
        scene.cloudRequest = newFlowCloudRequest(now, '', account.id, creditSource);
        scene.status = 'diminta_cloud';
        scene.decisions = [...(scene.decisions || []), {
          decision: 'cloud_request',
          note: `Generate via Kuro (cloud) di ${account.label}, estimasi ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit ${creditSource === 'bulanan_plus' ? 'cadangan bulanan' : 'harian'}`,
          at: now,
          creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
          accountId: account.id,
          creditSource,
        }].slice(-100);
        scene.updatedAt = now;
        return { value: { scene, used } };
      });
      if (result.response) return result.response;
      const { scene, used } = result.value;
      await audit(env, {
        event: 'flow_cloud_request', ip: clientIp(req),
        episodeId: scene.episodeId, sceneId: scene.id,
        creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: scene.episodeId,
        title: `Perintah generate cloud: ${scene.title}`.slice(0, 120),
        detail: `Kuro diminta generate adegan ${scene.id} di Google Flow dari browser cloud memakai ${flowAccountById(scene.cloudRequest?.accountId).label} (${scene.cloudRequest?.creditSource === 'bulanan_plus' ? 'cadangan bulanan' : 'jatah harian'}). Estimasi ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit.`,
        status: 'dikerjakan',
      }, { fromUser: true });
      await bumpWakeVersion(env);
      return json({
        scene, creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
        accountId: normalizeFlowAccountId(scene.cloudRequest?.accountId),
        creditsUsedToday: used + FLOW_CLOUD_CREDIT_PER_SCENE,
        dailyCap: FLOW_CLOUD_DAILY_CREDIT_CAP,
        revision: result.revision,
      });
    }
    const flowCloudCancel = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)\/generate-cloud\/cancel$/);
    if (flowCloudCancel && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'flowScenes', (scenes, { attempt }) => {
        const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowCloudCancel[1])
          && item.id === decodeURIComponent(flowCloudCancel[2]));
        if (!scene) return { fail: [404, { error: 'not found' }] };
        if (attempt > 0 && scene.cloudRequest?.status === 'dibatalkan'
          && scene.cloudRequest?.finishedAt === now) {
          return { changed: false, value: scene };
        }
        if (scene.status !== 'diminta_cloud' || scene.cloudRequest?.status !== 'diminta') {
          return { fail: [409, {
            error: 'not_cancellable',
            message: 'Perintah ini sudah mulai dikerjakan Kuro atau tidak aktif, jadi tidak bisa dibatalkan dari dashboard.',
          }] };
        }
        scene.cloudRequest = { ...scene.cloudRequest, status: 'dibatalkan', finishedAt: now };
        scene.status = scene.clip ? 'generate_ulang' : 'menunggu_generate';
        scene.decisions = [...(scene.decisions || []), {
          decision: 'cloud_cancel', note: 'Perintah generate cloud dibatalkan user', at: now,
        }].slice(-100);
        scene.updatedAt = now;
        return { value: scene };
      });
      if (result.response) return result.response;
      const scene = result.value;
      await audit(env, {
        event: 'flow_cloud_cancel', ip: clientIp(req),
        episodeId: scene.episodeId, sceneId: scene.id,
      });
      await appendActivity(env, {
        employeeId: 'user', scope: 'longform', refId: scene.episodeId,
        title: `Perintah generate cloud dibatalkan: ${scene.title}`.slice(0, 120),
        detail: 'Dibatalkan sebelum Kuro mulai, kredit Flow tidak dipakai untuk adegan ini.',
        status: 'info',
      }, { fromUser: true });
      await bumpWakeVersion(env);
      return json({ scene, revision: result.revision });
    }
    const flowAccountConnected = url.pathname.match(/^\/kuro\/flow-accounts\/([^/]+)\/connected$/);
    if (flowAccountConnected && req.method === 'POST') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const accountId = decodeURIComponent(flowAccountConnected[1]);
      if (!FLOW_ACCOUNTS.some((a) => a.id === accountId)) return json({ error: 'unknown account' }, 404);
      const body = await req.json().catch(() => ({}));
      const connected = body?.connected !== false;
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'flowAccounts', (list) => {
        const existing = list.find((item) => item.id === accountId);
        if (existing) {
          existing.connected = connected;
          existing.connectedAt = connected ? (existing.connectedAt || now) : null;
          existing.updatedAt = now;
        } else {
          list.push({ id: accountId, connected, connectedAt: connected ? now : null, updatedAt: now });
        }
        return { value: list };
      });
      if (result.response) return result.response;
      await audit(env, { event: 'flow_account_connected', accountId, connected });
      const scenes = await readFlowScenes(env);
      return json({ accounts: flowAccountsUsage(scenes, await readFlowAccountsState(env)), revision: result.revision });
    }
    if (url.pathname === '/kuro/flow-generate-queue' && req.method === 'GET') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const { list, revision } = await readCollection(env, 'flowScenes');
      const scenes = list
        .filter((scene) => ['diminta_cloud', 'dikerjakan_cloud'].includes(scene.status)
          && ['diminta', 'dikerjakan'].includes(scene.cloudRequest?.status))
        .sort((a, b) => String(a.cloudRequest.requestedAt).localeCompare(String(b.cloudRequest.requestedAt))
          || ((a.priority || 999) - (b.priority || 999)) || (a.order - b.order));
      return json({
        scenes,
        accounts: flowAccountsUsage(list, await readFlowAccountsState(env)),
        creditEstimate: scenes.reduce((total, scene) => total + (scene.cloudRequest.creditEstimate || 0), 0),
        revision,
      });
    }
    const flowCloudKuro = url.pathname.match(/^\/kuro\/flow-scenes\/([^/]+)\/([^/]+)\/generate-cloud\/(start|fail|resume)$/);
    if (flowCloudKuro && req.method === 'POST') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const note = cleanText(body?.note, 2000);
      const accountsState = await readFlowAccountsState(env);
      if (flowCloudKuro[3] === 'fail' && !note.trim()) {
        return json({ error: 'note_required', message: 'Tulis alasan gagalnya.' }, 400);
      }
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'flowScenes', (scenes, { attempt }) => {
      const scene = scenes.find((item) => item.episodeId === decodeURIComponent(flowCloudKuro[1])
        && item.id === decodeURIComponent(flowCloudKuro[2]));
      if (!scene) return { fail: [404, { error: 'not found' }] };
      if (attempt > 0 && scene.updatedAt === now
        && ((['start', 'resume'].includes(flowCloudKuro[3]) && scene.status === 'dikerjakan_cloud'
            && scene.cloudRequest?.startedAt === now)
          || (flowCloudKuro[3] === 'fail' && scene.cloudRequest?.status === 'gagal'
            && scene.cloudRequest?.finishedAt === now))) {
        return { changed: false, value: scene };
      }
      if (flowCloudKuro[3] === 'start') {
        if (scene.status !== 'diminta_cloud' || scene.cloudRequest?.status !== 'diminta') {
          return { fail: [409, { error: 'not_requested', message: 'Tidak ada perintah cloud aktif untuk adegan ini.' }] };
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
          return { fail: [409, {
            error: 'not_resumable',
            message: 'Hanya perintah cloud gagal dari dashboard yang belum punya klip yang bisa dipulihkan.',
          }] };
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
          return { fail: [409, { error: 'not_active', message: 'Tidak ada perintah cloud aktif untuk adegan ini.' }] };
        }
        const fromAccountId = normalizeFlowAccountId(scene.cloudRequest?.accountId);
        // Pengalihan: bila akun gagal (login/kredit) dan akun terhubung
        // lain masih berjatah harian, perintah yang sama pindah akun
        // tanpa perintah baru dan tanpa eksekusi dobel. Kredit akun asal
        // tetap terhitung hari ini karena mungkin sudah terpakai.
        const rerouteTo = body?.reroute
          ? flowAccountsUsage(scenes, accountsState).find((a) => a.connected
            && a.id !== fromAccountId
            && a.remainingToday >= FLOW_CLOUD_CREDIT_PER_SCENE)
          : null;
        if (rerouteTo) {
          scene.cloudRequest = {
            ...scene.cloudRequest, status: 'diminta', accountId: rerouteTo.id,
            creditSource: 'harian', startedAt: null, finishedAt: null, failureNote: '',
          };
          scene.status = 'diminta_cloud';
          scene.decisions = [...(scene.decisions || []), {
            decision: 'cloud_rerouted',
            note: `Dialihkan dari ${flowAccountById(fromAccountId).label} ke ${rerouteTo.label}: ${note}`,
            at: now, accountId: rerouteTo.id, creditSource: 'harian',
            creditEstimate: FLOW_CLOUD_CREDIT_PER_SCENE,
          }].slice(-100);
        } else {
          scene.cloudRequest = {
            ...scene.cloudRequest, status: 'gagal', finishedAt: now, failureNote: note,
          };
          scene.status = scene.clip ? 'generate_ulang' : 'menunggu_generate';
          scene.decisions = [...(scene.decisions || []), {
            decision: 'cloud_failed', note, at: now, accountId: fromAccountId,
          }].slice(-100);
        }
      }
      scene.updatedAt = now;
      return { value: scene };
      });
      if (result.response) return result.response;
      const scene = result.value;
      await appendActivity(env, {
        employeeId: 'animator', scope: 'longform', refId: scene.episodeId,
        title: flowCloudKuro[3] === 'start'
          ? `Generate cloud dimulai: ${scene.title}`.slice(0, 120)
          : flowCloudKuro[3] === 'resume'
            ? `Generate cloud dilanjutkan: ${scene.title}`.slice(0, 120)
            : `Generate cloud gagal: ${scene.title}`.slice(0, 120),
        detail: flowCloudKuro[3] === 'fail'
          ? note
          : `Kuro generate adegan ${scene.id} di Google Flow dari browser cloud memakai ${flowAccountById(scene.cloudRequest?.accountId).label}, estimasi ${scene.cloudRequest.creditEstimate} kredit.`,
        status: flowCloudKuro[3] === 'fail' ? 'bermasalah' : 'dikerjakan',
      });
      return json({ scene, revision: result.revision });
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
      await env.TASKS_KV.put(`attachment:${key}`, bytes);
      await env.TASKS_KV.put(`attachment-meta:${key}`, JSON.stringify(clip));
      const result = await mutateCollection(env, 'flowScenes', (current, { attempt }) => {
        const target = current.find((item) => item.episodeId === scene.episodeId && item.id === scene.id);
        if (!target) return { fail: [404, { error: 'not found' }] };
        if (attempt > 0 && target.clip?.key === key) {
          return { changed: false, value: { scene: target, oldKey: null } };
        }
        // Perintah user bisa saja dibatalkan selama klip diunggah:
        // validasi ulang di data terbaru sebelum menerima klip.
        if (!['diminta_cloud', 'dikerjakan_cloud'].includes(target.status)
          || !['diminta', 'dikerjakan'].includes(target.cloudRequest?.status)) {
          return { fail: [409, {
            error: 'not_requested',
            message: 'Klip cloud hanya diterima untuk adegan yang diperintah user dari dashboard.',
          }] };
        }
        const oldKey = target.clip?.key;
        target.clip = clip;
        target.cloudRequest = { ...target.cloudRequest, status: 'selesai', finishedAt: now };
        target.status = 'terupload';
        target.uploadedAt = now;
        target.approvedAt = null;
        target.decisions = [...(target.decisions || []), {
          decision: 'cloud_upload', note: name, at: now,
        }].slice(-100);
        target.updatedAt = now;
        return { value: { scene: target, oldKey } };
      });
      if (result.response) {
        await env.TASKS_KV.delete(`attachment:${key}`);
        await env.TASKS_KV.delete(`attachment-meta:${key}`);
        return result.response;
      }
      const { scene: uploadedScene, oldKey } = result.value;
      if (oldKey && oldKey !== key) {
        await env.TASKS_KV.delete(`attachment:${oldKey}`);
        await env.TASKS_KV.delete(`attachment-meta:${oldKey}`);
      }
      await appendActivity(env, {
        employeeId: 'animator', scope: 'longform', refId: uploadedScene.episodeId,
        title: `Klip hasil generate cloud terupload: ${uploadedScene.title}`.slice(0, 120),
        detail: `Adegan ${uploadedScene.id} menunggu QC dan keputusan Setujui / Minta generate ulang.`,
        status: 'menunggu_konfirmasi',
        attachments: [clip],
      });
      return json({ scene: uploadedScene, revision: result.revision });
    }
    const flowPatch = url.pathname.match(/^\/flow-scenes\/([^/]+)\/([^/]+)$/);
    if (flowPatch && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== 'object') return json({ error: 'invalid patch' }, 400);
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'flowScenes', (scenes) => {
        const index = scenes.findIndex((item) => item.episodeId === decodeURIComponent(flowPatch[1])
          && item.id === decodeURIComponent(flowPatch[2]));
        if (index < 0) return { fail: [404, { error: 'not found' }] };
        const existing = scenes[index];
        const cleaned = cleanFlowScene({
          ...existing, ...body, id: existing.id, episodeId: existing.episodeId,
        }, now);
        if (!cleaned) return { fail: [400, { error: 'invalid flow scene item' }] };
        // Keputusan/antrean user dipertahankan dari server. Kuro hanya
        // boleh mengembalikan adegan ke menunggu_generate setelah QC,
        // misalnya prompt diperbaiki. Menyetujui tetap milik user.
        const merged = mergeFlowScene(cleaned, existing, now);
        if (body.status === 'menunggu_generate'
          && !['disetujui', 'diminta_cloud', 'dikerjakan_cloud'].includes(existing.status)) {
          merged.status = 'menunggu_generate';
          merged.cloudRequest = null;
          merged.approvedAt = null;
        }
        scenes[index] = merged;
        return { value: merged };
      });
      if (result.response) return result.response;
      const merged = result.value;
      return json({ scene: merged, revision: result.revision });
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
      return json({ ok: true, key: previewMatch[1] });
    }
    if (url.pathname === '/audit' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const { list, revision } = await readCollection(env, 'audit');
      return json({ audit: list.slice(-100).reverse(), revision });
    }
    if (url.pathname === '/tasks' && req.method === 'GET') {
      if (!session && !kuro) return json({ error: 'unauthorized' }, 401);
      const read = await readCollectionsConditional(req, env, ['tasks', 'longform']);
      if (read.notModified) return notModified(read.etag);
      const tasks = read.lists.tasks.map((task) => annotateLongformTask(task, read.lists.longform));
      return jsonEtag({ tasks, revision: read.revisions.tasks }, read.etag);
    }
    // Polling rutin dashboard dalam satu permintaan: batch, jadwal,
    // long-form, dan ringkasan log. Sesi dibaca sekali, dan bila
    // keempat revisi tidak berubah jawabannya 304 tanpa membaca
    // data koleksi sama sekali. Endpoint per koleksi tetap ada
    // untuk kompatibilitas.
    if (url.pathname === '/routine' && req.method === 'GET') {
      if (!session && !kuro) return json({ error: 'unauthorized' }, 401);
      const read = await readCollectionsConditional(
        req, env, ['batches', 'schedules', 'longform', 'activity'],
      );
      if (read.notModified) return notModified(read.etag);
      return jsonEtag({
        batches: read.lists.batches.sort((a, b) => new Date(a.airStart || 0) - new Date(b.airStart || 0)),
        schedules: read.lists.schedules.sort((a, b) => new Date(a.runAt) - new Date(b.runAt)),
        episodes: read.lists.longform.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)),
        summary: activitySummaryOf(read.lists.activity),
        revisions: read.revisions,
      }, read.etag);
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
      const result = await mutateCollection(env, 'tasks', (tasks) => {
        const incoming = JSON.parse(JSON.stringify(task));
        const existing = tasks.findIndex((t) => t.id === incoming.id);
        if (existing >= 0) tasks[existing] = { ...tasks[existing], ...incoming };
        else tasks.push(incoming);
        return { value: tasks.find((t) => t.id === incoming.id) };
      });
      if (result.response) return result.response;
      await env.TASKS_KV.put(hourKey, String(count + 1), { expirationTtl: 3600 });
      // Audit hanya untuk kejadian keamanan/keputusan user; operasi
      // rutin sudah tercatat di activity-log, tidak didobel ke audit
      // (hemat tulis KV).
      if (sensitive) {
        await audit(env, {
          event: 'tugas_dibuat', ip: clientIp(req), taskId: task.id,
          employeeId: task.employeeId, sensitive,
        });
      }
      await bumpWakeVersion(env);
      return json({ task: result.value, revision: result.revision }, 201);
    }

    const decisionMatch = url.pathname.match(/^\/tasks\/(.+)\/(approve|reject)$/);
    if (decisionMatch && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const episodes = await readLongform(env);
      const approve = decisionMatch[2] === 'approve';
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'tasks', (tasks, { attempt }) => {
        const task = tasks.find((t) => t.id === decodeURIComponent(decisionMatch[1]));
        if (!task) return { fail: [404, { error: 'not found' }] };
        if (attempt > 0 && task.updatedAt === now
          && ((approve && task.approvedAt === now) || (!approve && task.status === 'gagal'))) {
          return { changed: false, value: task };
        }
        const linkedEpisode = matchLongformEpisode(task, episodes);
        if (linkedEpisode) {
          return { fail: [409, { error: 'gate_managed', longformEpisodeId: linkedEpisode.id }] };
        }
        if (task.status !== 'persetujuan') {
          return { fail: [409, { error: 'not_pending_approval', status: task.status }] };
        }
        task.status = approve ? 'menunggu' : 'gagal';
        if (approve) {
          task.approvedAt = now;
          task.approvedBy = { ip: clientIp(req), ua: clientUa(req) };
          task.result = 'Disetujui dari dashboard, menunggu dikerjakan Kuro.';
        } else {
          task.result = 'Ditolak dari dashboard.';
        }
        task.updatedAt = now;
        return { value: task };
      });
      if (result.response) return result.response;
      const task = result.value;
      await audit(env, {
        event: approve ? 'tugas_disetujui' : 'tugas_ditolak',
        ip: clientIp(req), taskId: task.id,
      });
      await bumpWakeVersion(env);
      return json({ task, revision: result.revision });
    }
    const match = url.pathname.match(/^\/tasks\/(.+)$/);
    if (match && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      let attachments;
      if (body.resultAttachments !== undefined || body.resultAttachment !== undefined) {
        const list = body.resultAttachments !== undefined
          ? body.resultAttachments
          : (body.resultAttachment ? [body.resultAttachment] : []);
        attachments = cleanAttachments(list);
        if (!attachments) return json({ error: 'invalid resultAttachments' }, 400);
      }
      const episodes = await readLongform(env);
      const now = new Date().toISOString();
      const result = await mutateCollection(env, 'tasks', (tasks) => {
        const task = tasks.find((t) => t.id === decodeURIComponent(match[1]));
        if (!task) return { fail: [404, { error: 'not found' }] };
        const before = task.status;
        if (typeof body.longformEpisodeId === 'string' && body.longformEpisodeId) {
          task.longformEpisodeId = body.longformEpisodeId.slice(0, 80);
          task.gateManaged = true;
        }
        const linkedEpisode = matchLongformEpisode(task, episodes);
        if (linkedEpisode) {
          task.longformEpisodeId = linkedEpisode.id;
          task.gateManaged = true;
        }
        // Persetujuan tugas sensitif hanya sesi dashboard: Kuro tidak
        // bisa mengeluarkan tugas dari 'persetujuan' sendiri (termasuk
        // dengan menautkannya ke episode di patch yang sama), dan tidak
        // bisa memasukkan tugas ke 'persetujuan' (status itu hanya
        // dibuat server saat tugas sensitif dibuat). Tugas terhubung
        // episode keluar dari status ini hanya lewat sinkronisasi
        // keputusan gerbang Long-form oleh server.
        if (before === 'persetujuan'
          && body.status && body.status !== 'persetujuan') {
          return { fail: [409, {
            error: 'approval_required',
            message: 'Tugas sensitif menunggu persetujuan user di dashboard.',
            status: before,
          }] };
        }
        if (['menunggu', 'dikerjakan', 'persetujuan', 'selesai', 'gagal'].includes(body.status)) {
          if (body.status === 'persetujuan' && before !== 'persetujuan') {
            task.status = linkedEpisode ? 'dikerjakan' : before;
          } else {
            task.status = body.status;
          }
        }
        if (typeof body.result === 'string') task.result = body.result.slice(0, 8000);
        if (attachments !== undefined) task.resultAttachments = attachments;
        task.updatedAt = now;
        return { value: { task, before } };
      });
      if (result.response) return result.response;
      const { task, before } = result.value;
      return json({ task, revision: result.revision });
    }
    return json({ error: 'not found' }, 404);
  },
};
