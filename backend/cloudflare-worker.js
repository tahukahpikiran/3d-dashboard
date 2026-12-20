// Backend antrean tugas dashboard Tahukah Pikiran (Cloudflare Workers + KV).
// Bindings/secrets yang dibutuhkan:
//   KV namespace binding: TASKS_KV
//   Secret DASHBOARD_PASSPHRASE : kata sandi login dashboard (hanya untuk POST /login)
//   Secret KURO_TOKEN           : token khusus Kuro untuk mengubah status/hasil
//
// Hak akses:
//   Sesi dashboard (token dari /login, umur 5 hari): buat + baca tugas, audit, logout.
//   KURO_TOKEN: baca tugas + ubah status/hasil. Tidak bisa membuat tugas.
//   Tugas sensitif otomatis berstatus 'persetujuan' dan menunggu persetujuan user di chat.
const CORS = {
  'Access-Control-Allow-Origin': 'https://tahukahpikiran.github.io',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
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

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: { ...CORS, ...SECURITY } });
    if (url.pathname === '/health') return json({ ok: true });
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
    if (url.pathname === '/audit' && req.method === 'GET') {
      if (!session) return json({ error: 'unauthorized' }, 401);
      const raw = await env.TASKS_KV.get('audit');
      const log = raw ? JSON.parse(raw) : [];
      return json({ audit: log.slice(-100).reverse() });
    }
    if (url.pathname === '/tasks' && req.method === 'GET') {
      if (!session && !kuro) return json({ error: 'unauthorized' }, 401);
      return json({ tasks: await readTasks(env) });
    }
    if (url.pathname === '/tasks' && req.method === 'POST') {
      if (!session) return json({ error: kuro ? 'forbidden' : 'unauthorized' }, kuro ? 403 : 401);
      const hourKey = `taskrate:${session.hash}:${new Date().toISOString().slice(0, 13)}`;
      const count = Number(await env.TASKS_KV.get(hourKey)) || 0;
      if (count >= TASK_LIMIT_PER_HOUR) return json({ error: 'rate_limited' }, 429);
      const body = await req.json().catch(() => null);
      if (!body?.id || !body?.title || !body?.employeeId) return json({ error: 'invalid task' }, 400);
      const text = `${body.title} ${body.instruction || ''}`.toLowerCase();
      const sensitive = SENSITIVE.some((word) => text.includes(word));
      const tasks = await readTasks(env);
      const task = {
        id: String(body.id), employeeId: String(body.employeeId),
        title: String(body.title).slice(0, 200),
        instruction: String(body.instruction || '').slice(0, 4000),
        priority: ['rendah', 'normal', 'tinggi'].includes(body.priority) ? body.priority : 'normal',
        status: sensitive ? 'persetujuan' : 'menunggu',
        sensitive,
        result: '',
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
      return json({ task }, 201);
    }
    const match = url.pathname.match(/^\/tasks\/(.+)$/);
    if (match && req.method === 'PATCH') {
      if (!kuro) return json({ error: session ? 'forbidden' : 'unauthorized' }, session ? 403 : 401);
      const body = await req.json().catch(() => ({}));
      const tasks = await readTasks(env);
      const task = tasks.find((t) => t.id === decodeURIComponent(match[1]));
      if (!task) return json({ error: 'not found' }, 404);
      const before = task.status;
      if (['menunggu', 'dikerjakan', 'persetujuan', 'selesai', 'gagal'].includes(body.status)) task.status = body.status;
      if (typeof body.result === 'string') task.result = body.result.slice(0, 8000);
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
