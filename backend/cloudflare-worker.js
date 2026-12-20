// Backend antrean tugas dashboard Tahukah Pikiran (Cloudflare Workers + KV).
// Bindings/secrets yang dibutuhkan:
//   KV namespace binding: TASKS_KV
//   Secret DASHBOARD_PASSPHRASE : kata sandi dashboard (dipakai browser user)
//   Secret KURO_TOKEN           : token khusus Kuro untuk mengubah status/hasil
const CORS = {
  'Access-Control-Allow-Origin': 'https://tahukahpikiran.github.io',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', ...CORS },
});
const authed = (req, secret) => Boolean(secret) && req.headers.get('Authorization') === `Bearer ${secret}`;

async function readTasks(env) {
  const raw = await env.TASKS_KV.get('tasks');
  return raw ? JSON.parse(raw) : [];
}
async function writeTasks(env, tasks) {
  await env.TASKS_KV.put('tasks', JSON.stringify(tasks.slice(-200)));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/health') return json({ ok: true });

    const isDashboard = authed(req, env.DASHBOARD_PASSPHRASE);
    const isKuro = authed(req, env.KURO_TOKEN);
    if (!isDashboard && !isKuro) return json({ error: 'unauthorized' }, 401);

    if (url.pathname === '/tasks' && req.method === 'GET') {
      return json({ tasks: await readTasks(env) });
    }
    if (url.pathname === '/tasks' && req.method === 'POST') {
      const body = await req.json().catch(() => null);
      if (!body?.id || !body?.title || !body?.employeeId) return json({ error: 'invalid task' }, 400);
      const tasks = await readTasks(env);
      const task = {
        id: String(body.id), employeeId: String(body.employeeId),
        title: String(body.title).slice(0, 200),
        instruction: String(body.instruction || '').slice(0, 4000),
        priority: ['rendah', 'normal', 'tinggi'].includes(body.priority) ? body.priority : 'normal',
        status: 'menunggu', result: '',
        createdAt: body.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const existing = tasks.findIndex((t) => t.id === task.id);
      if (existing >= 0) tasks[existing] = { ...tasks[existing], ...task };
      else tasks.push(task);
      await writeTasks(env, tasks);
      return json({ task }, 201);
    }
    const match = url.pathname.match(/^\/tasks\/(.+)$/);
    if (match && req.method === 'PATCH') {
      if (!isKuro && !isDashboard) return json({ error: 'unauthorized' }, 401);
      const body = await req.json().catch(() => ({}));
      const tasks = await readTasks(env);
      const task = tasks.find((t) => t.id === decodeURIComponent(match[1]));
      if (!task) return json({ error: 'not found' }, 404);
      if (['menunggu', 'dikerjakan', 'persetujuan', 'selesai', 'gagal'].includes(body.status)) task.status = body.status;
      if (typeof body.result === 'string') task.result = body.result.slice(0, 8000);
      task.updatedAt = new Date().toISOString();
      await writeTasks(env, tasks);
      return json({ task });
    }
    return json({ error: 'not found' }, 404);
  },
};
