// Mock test backend dashboard Tahukah Pikiran (tanpa Cloudflare asli).
// Jalankan: node --test backend/cloudflare-worker.test.mjs
// Menguji konkurensi optimistis KV, gerbang server-owned (token Kuro
// tidak bisa menulis keputusan user), dan jalur baca read-only Kuro.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './cloudflare-worker.js';

class MockKV {
  constructor() {
    this.map = new Map();
    this.onGet = null;
  }

  async get(key, type) {
    if (this.onGet) await this.onGet(key, this);
    const value = this.map.get(key);
    if (value === undefined) return null;
    if (type === 'arrayBuffer') {
      return typeof value === 'string' ? new TextEncoder().encode(value).buffer : value;
    }
    return value;
  }

  async put(key, value) { this.map.set(key, value); }

  async delete(key) { this.map.delete(key); }

  async list({ prefix = '' } = {}) {
    return {
      keys: [...this.map.keys()].filter((key) => key.startsWith(prefix)).map((name) => ({ name })),
    };
  }

  seed(key, value) { this.map.set(key, JSON.stringify(value)); }

  read(key) {
    const raw = this.map.get(key);
    return raw ? JSON.parse(raw) : null;
  }
}

function makeEnv() {
  return {
    TASKS_KV: new MockKV(),
    KURO_TOKEN: 'kuro-test-token',
    DASHBOARD_PASSPHRASE: 'passphrase-test',
  };
}

async function call(env, path, { method = 'GET', token = null, body = undefined, headers = {} } = {}) {
  const response = await worker.fetch(new Request(`https://worker.test${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }), env);
  const data = await response.json().catch(() => null);
  return { status: response.status, data, headers: response.headers };
}

const kuro = (env, path, options = {}) => call(env, path, { ...options, token: env.KURO_TOKEN });

async function login(env) {
  const { status, data } = await call(env, '/login', {
    method: 'POST', body: { passphrase: env.DASHBOARD_PASSPHRASE },
  });
  assert.equal(status, 200);
  return data.token;
}

const PAST = '2026-01-01T00:00:00.000Z';
function batchSeed(id, overrides = {}) {
  return {
    id,
    label: `Batch ${id}`,
    airStart: '2026-12-21T05:30:00.000Z',
    airEnd: '2026-12-25T13:30:00.000Z',
    stage: 'konfirmasi',
    stages: [
      { key: 'naskah', label: 'Naskah', employeeId: 'riset-naskah', status: 'selesai', note: '', updatedAt: PAST },
      { key: 'konfirmasi', label: 'Konfirmasi', employeeId: 'user', status: 'menunggu_konfirmasi', note: '', updatedAt: PAST },
      { key: 'penjadwalan', label: 'Penjadwalan', employeeId: 'monitor', status: 'menunggu', note: '', updatedAt: PAST },
    ],
    videos: [{
      id: `${id}-v1`, code: 'H99', title: 'Video uji', part: 1, topic: 'uji',
      airDate: null, status: 'menunggu_konfirmasi', previewKey: '', previewSize: 0,
      revisionNote: '', approvedAt: null, updatedAt: PAST,
    }],
    notify: true,
    createdAt: PAST,
    updatedAt: PAST,
    ...overrides,
  };
}

function longformSeed(overrides = {}) {
  const stage = (key, status) => ({
    key, label: key, employeeId: 'long-form', employeeIds: ['long-form'],
    status, note: '', attachments: [], revisionNote: '', approvedAt: null,
    decisions: [], updatedAt: PAST,
  });
  return {
    id: 'longform-episode-01',
    code: 'Episode 1',
    title: 'Kenapa Otakmu Paling Berisik Jam 2 Pagi?',
    targetDuration: '5-7 menit',
    stage: 'persetujuan_gaya',
    stages: [
      stage('struktur', 'selesai'),
      stage('tes_adegan', 'selesai'),
      stage('persetujuan_gaya', 'menunggu_konfirmasi'),
      stage('produksi_bab', 'menunggu'),
      stage('konfirmasi_final', 'menunggu'),
    ],
    chapters: [],
    notify: true,
    note: '',
    airDate: null,
    createdAt: PAST,
    updatedAt: PAST,
    ...overrides,
  };
}

function flowSceneSeed(id, overrides = {}) {
  return {
    id,
    episodeId: 'longform-episode-01',
    chapterId: 'hook',
    order: 1,
    title: `Adegan ${id}`,
    durationSeconds: 8,
    prompt: 'prompt uji',
    negativePrompt: '',
    consistencyNote: '',
    priority: null,
    qcNote: '',
    status: 'menunggu_generate',
    cloudRequest: null,
    clip: null,
    flowShareUrl: '',
    userNote: '',
    decisions: [],
    uploadedAt: null,
    approvedAt: null,
    createdAt: PAST,
    updatedAt: PAST,
    ...overrides,
  };
}

test('jalur baca read-only Kuro: batches/longform/activity/schedules, 401 tanpa auth', async () => {
  const env = makeEnv();
  env.TASKS_KV.seed('production-batches', [batchSeed('batch-a')]);
  env.TASKS_KV.seed('longform-episodes', [longformSeed()]);
  env.TASKS_KV.seed('activity-log', []);
  env.TASKS_KV.seed('work-schedules', [{
    id: 'cek-1', title: 'Cek pra-tayang', employeeId: 'monitor',
    runAt: '2026-12-22T04:00:00.000Z', status: 'menunggu', result: '', updatedAt: PAST,
  }]);
  const session = await login(env);
  for (const path of ['/batches', '/longform', '/activity', '/schedules']) {
    assert.equal((await call(env, path)).status, 401, `${path} tanpa auth`);
    assert.equal((await call(env, path, { token: 'token-salah' })).status, 401, `${path} token salah`);
    const asKuro = await kuro(env, path);
    assert.equal(asKuro.status, 200, `${path} sebagai Kuro`);
    assert.equal(typeof asKuro.data.revision, 'number', `${path} menyertakan revision`);
    assert.equal((await call(env, path, { token: session })).status, 200, `${path} sebagai sesi`);
  }
  // Baca Kuro tidak membuka tulis keputusan user.
  assert.equal((await kuro(env, '/batches/batch-a/videos/batch-a-v1/approve', { method: 'POST', body: {} })).status, 403);
  assert.equal((await kuro(env, '/longform/longform-episode-01/gates/persetujuan_gaya/approve', { method: 'POST', body: {} })).status, 403);
});

test('gerbang batch: PUT/PATCH Kuro tidak bisa menulis approvedAt/revisionNote/status konfirmasi', async () => {
  const env = makeEnv();
  env.TASKS_KV.seed('production-batches', [batchSeed('batch-a')]);
  const forged = batchSeed('batch-a', { stage: 'penjadwalan', updatedAt: '2026-06-01T00:00:00.000Z' });
  forged.videos[0] = {
    ...forged.videos[0], status: 'selesai',
    approvedAt: '2026-06-01T00:00:00.000Z', revisionNote: 'palsu',
  };
  forged.stages = forged.stages.map((stage) => (
    stage.key === 'konfirmasi' ? { ...stage, status: 'selesai' } : stage
  ));
  const put = await kuro(env, '/batches', { method: 'PUT', body: { batches: [forged] } });
  assert.equal(put.status, 200);
  let stored = env.TASKS_KV.read('production-batches')[0];
  assert.equal(stored.videos[0].approvedAt, null);
  assert.equal(stored.videos[0].revisionNote, '');
  assert.equal(stored.videos[0].status, 'menunggu_konfirmasi');
  assert.equal(stored.stages.find((s) => s.key === 'konfirmasi').status, 'menunggu_konfirmasi');
  assert.equal(stored.stage, 'konfirmasi');

  const patch = await kuro(env, '/batches/batch-a', {
    method: 'PATCH',
    body: {
      stage: 'tayang',
      stages: [{ key: 'konfirmasi', status: 'revisi' }],
      videos: [{ id: 'batch-a-v1', status: 'revisi', approvedAt: '2026-06-02T00:00:00.000Z', revisionNote: 'palsu lagi' }],
    },
  });
  assert.equal(patch.status, 200);
  stored = env.TASKS_KV.read('production-batches')[0];
  assert.equal(stored.videos[0].approvedAt, null);
  assert.equal(stored.videos[0].revisionNote, '');
  assert.equal(stored.videos[0].status, 'menunggu_konfirmasi');
  assert.equal(stored.stage, 'konfirmasi');

  // Sesi user tetap bisa memutuskan, dan sesudah itu Kuro tidak bisa menghapusnya.
  const session = await login(env);
  const approve = await call(env, '/batches/batch-a/videos/batch-a-v1/approve', {
    method: 'POST', token: session, body: {},
  });
  assert.equal(approve.status, 200);
  assert.ok(approve.data.video.approvedAt);
  assert.equal(approve.data.batch.stage, 'penjadwalan');
  const approvedAt = approve.data.video.approvedAt;

  const wipe = batchSeed('batch-a', { updatedAt: '2026-07-01T00:00:00.000Z' });
  wipe.videos[0] = { ...wipe.videos[0], status: 'menunggu', approvedAt: null, revisionNote: 'hapus' };
  await kuro(env, '/batches', { method: 'PUT', body: { batches: [wipe] } });
  stored = env.TASKS_KV.read('production-batches')[0];
  assert.equal(stored.videos[0].approvedAt, approvedAt);
  assert.equal(stored.videos[0].revisionNote, '');

  // Batch baru dari Kuro (placeholder) mulai tanpa keputusan user.
  const placeholder = batchSeed('batch-h33-h37', { stage: 'naskah' });
  placeholder.videos[0] = { ...placeholder.videos[0], status: 'tayang', approvedAt: PAST, revisionNote: 'x' };
  const created = await kuro(env, '/batches', { method: 'POST', body: { batch: placeholder } });
  assert.equal(created.status, 201);
  assert.equal(created.data.batch.videos[0].approvedAt, null);
  assert.equal(created.data.batch.videos[0].status, 'menunggu_konfirmasi');
});

test('gerbang longform: Kuro tidak bisa menyetujui/merevisi gate, sesi bisa dan tugas tersinkron', async () => {
  const env = makeEnv();
  env.TASKS_KV.seed('longform-episodes', [longformSeed()]);
  env.TASKS_KV.seed('tasks', [{
    id: 'task-ep1', employeeId: 'long-form', title: 'Produksi Episode 1 long-form',
    instruction: '', status: 'persetujuan', sensitive: false,
    longformEpisodeId: 'longform-episode-01', gateManaged: true,
    result: '', resultAttachments: [], createdAt: PAST, updatedAt: PAST,
  }]);
  const forged = longformSeed({ stage: 'produksi_bab', updatedAt: '2026-06-01T00:00:00.000Z' });
  forged.stages = forged.stages.map((stage) => (stage.key === 'persetujuan_gaya'
    ? {
      ...stage, status: 'selesai', approvedAt: '2026-06-01T00:00:00.000Z',
      revisionNote: 'palsu', decisions: [{ decision: 'approve', note: 'palsu', at: PAST }],
    }
    : stage));
  const put = await kuro(env, '/longform', { method: 'PUT', body: { episodes: [forged] } });
  assert.equal(put.status, 200);
  let episode = env.TASKS_KV.read('longform-episodes')[0];
  let gate = episode.stages.find((s) => s.key === 'persetujuan_gaya');
  assert.equal(gate.status, 'menunggu_konfirmasi');
  assert.equal(gate.approvedAt, null);
  assert.equal(gate.revisionNote, '');
  assert.deepEqual(gate.decisions, []);
  assert.equal(episode.stage, 'persetujuan_gaya');

  const patch = await kuro(env, '/longform/longform-episode-01', {
    method: 'PATCH',
    body: {
      stage: 'penjadwalan',
      stages: [{ key: 'konfirmasi_final', status: 'selesai', approvedAt: PAST, revisionNote: 'x' }],
    },
  });
  assert.equal(patch.status, 200);
  episode = env.TASKS_KV.read('longform-episodes')[0];
  const finalGate = episode.stages.find((s) => s.key === 'konfirmasi_final');
  assert.equal(finalGate.status, 'menunggu');
  assert.equal(finalGate.approvedAt, null);
  assert.equal(episode.stage, 'persetujuan_gaya');

  const session = await login(env);
  const approve = await call(env, '/longform/longform-episode-01/gates/persetujuan_gaya/approve', {
    method: 'POST', token: session, body: {},
  });
  assert.equal(approve.status, 200);
  assert.equal(approve.data.stage.status, 'selesai');
  assert.ok(approve.data.stage.approvedAt);
  assert.equal(approve.data.episode.stage, 'produksi_bab');
  // Satu persetujuan gerbang menyinkronkan tugas terhubung, tanpa persetujuan kedua.
  const task = env.TASKS_KV.read('tasks')[0];
  assert.equal(task.status, 'dikerjakan');
  assert.equal((await call(env, '/tasks/task-ep1/approve', { method: 'POST', token: session, body: {} })).status, 409);
});

test('gerbang Flow: keputusan/antrean user dipertahankan, approve saat cloud aktif tetap 409, kredit dari riwayat', async () => {
  const env = makeEnv();
  const queued = flowSceneSeed('ep01-s04-siang-malam', {
    order: 4,
    status: 'diminta_cloud',
    cloudRequest: {
      status: 'diminta', requestedAt: new Date().toISOString(), requestedBy: 'dashboard',
      creditEstimate: 10, model: 'Veo 3.1 Lite', durationSeconds: 8, batchId: '',
      startedAt: null, finishedAt: null, failureNote: '',
    },
    decisions: [{ decision: 'cloud_request', note: 'perintah user', at: new Date().toISOString(), creditEstimate: 10 }],
  });
  const uploaded = flowSceneSeed('ep01-s01', {
    order: 1,
    status: 'terupload',
    clip: { key: 'flow-clip-1', name: 's01.mp4', contentType: 'video/mp4', kind: 'video', size: 10, uploadedAt: PAST },
    uploadedAt: PAST,
    decisions: [{ decision: 'upload', note: 's01.mp4', at: PAST }],
  });
  env.TASKS_KV.seed('flow-scenes', [uploaded, queued]);

  // PUT Kuro yang hanya menyertakan s01 dengan status palsu: s04 yang
  // sedang antre tidak hilang dan tidak berubah, s01 tidak jadi disetujui.
  const put = await kuro(env, '/flow-scenes', {
    method: 'PUT',
    body: {
      scenes: [{
        id: 'ep01-s01', episodeId: 'longform-episode-01', chapterId: 'hook', order: 1,
        title: 'Adegan ep01-s01', durationSeconds: 8, prompt: 'prompt baru',
        status: 'disetujui', approvedAt: PAST,
        decisions: [{ decision: 'approve', note: 'palsu', at: PAST }],
      }],
    },
  });
  assert.equal(put.status, 200);
  const scenes = env.TASKS_KV.read('flow-scenes');
  assert.equal(scenes.length, 2);
  const s01 = scenes.find((scene) => scene.id === 'ep01-s01');
  const s04 = scenes.find((scene) => scene.id === 'ep01-s04-siang-malam');
  assert.equal(s01.status, 'terupload');
  assert.equal(s01.approvedAt, null);
  assert.equal(s01.prompt, 'prompt baru');
  assert.deepEqual(s04.cloudRequest, queued.cloudRequest);
  assert.equal(s04.status, 'diminta_cloud');

  const session = await login(env);
  const approveQueued = await call(env, '/flow-scenes/longform-episode-01/ep01-s04-siang-malam/approve', {
    method: 'POST', token: session, body: {},
  });
  assert.equal(approveQueued.status, 409);
  assert.equal(approveQueued.data.error, 'cloud_request_active');
  assert.equal((await kuro(env, '/flow-scenes/longform-episode-01/ep01-s01/approve', { method: 'POST', body: {} })).status, 403);

  // Kredit hari ini dihitung dari riwayat cloud_request: 5 perintah
  // hari ini pada satu adegan menghabiskan batas 50.
  const env2 = makeEnv();
  const now = new Date().toISOString();
  env2.TASKS_KV.seed('flow-scenes', [
    flowSceneSeed('s-history', {
      decisions: Array.from({ length: 5 }, () => ({
        decision: 'cloud_request', note: 'x', at: now, creditEstimate: 10,
      })),
    }),
    flowSceneSeed('s-next', { order: 2 }),
  ]);
  const session2 = await login(env2);
  const capped = await call(env2, '/flow-scenes/longform-episode-01/s-next/generate-cloud', {
    method: 'POST', token: session2, body: {},
  });
  assert.equal(capped.status, 409);
  assert.equal(capped.data.error, 'daily_credit_cap');
  assert.equal(capped.data.accounts.find((a) => a.id === 'channel').creditsUsedToday, 50);
});

test('tugas sensitif: Kuro tidak bisa keluar dari persetujuan, activity user tidak bisa dipalsukan', async () => {
  const env = makeEnv();
  const session = await login(env);
  const created = await call(env, '/tasks', {
    method: 'POST', token: session,
    body: { id: 'task-sensitif', employeeId: 'monitor', title: 'Posting video besok', instruction: '' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.task.status, 'persetujuan');

  const bypass = await kuro(env, '/tasks/task-sensitif', {
    method: 'PATCH', body: { status: 'menunggu', approvedAt: PAST },
  });
  assert.equal(bypass.status, 409);
  assert.equal(bypass.data.error, 'approval_required');
  assert.equal(env.TASKS_KV.read('tasks')[0].status, 'persetujuan');
  assert.equal(env.TASKS_KV.read('tasks')[0].approvedAt, undefined);

  const approve = await call(env, '/tasks/task-sensitif/approve', { method: 'POST', token: session, body: {} });
  assert.equal(approve.status, 200);
  assert.equal(approve.data.task.status, 'menunggu');
  const work = await kuro(env, '/tasks/task-sensitif', { method: 'PATCH', body: { status: 'dikerjakan' } });
  assert.equal(work.status, 200);
  assert.equal(work.data.task.status, 'dikerjakan');

  // Menautkan tugas persetujuan ke episode pun tidak membuka jalan keluar.
  env.TASKS_KV.seed('longform-episodes', [longformSeed()]);
  const created2 = await call(env, '/tasks', {
    method: 'POST', token: session,
    body: { id: 'task-sensitif-2', employeeId: 'monitor', title: 'Jadwalkan posting', instruction: '' },
  });
  assert.equal(created2.data.task.status, 'persetujuan');
  const linkBypass = await kuro(env, '/tasks/task-sensitif-2', {
    method: 'PATCH',
    body: { status: 'dikerjakan', longformEpisodeId: 'longform-episode-01' },
  });
  assert.equal(linkBypass.status, 409);

  const forgedActivity = await kuro(env, '/activity', {
    method: 'POST',
    body: {
      employeeId: 'user', scope: 'batch', refId: 'batch-a',
      title: 'Video disetujui', detail: '', status: 'selesai',
    },
  });
  assert.equal(forgedActivity.status, 403);
});

test('PUT Flow basi tidak menimpa prompt yang lebih baru di server', async () => {
  const env = makeEnv();
  env.TASKS_KV.seed('flow-scenes', [flowSceneSeed('s01')]);
  const patch = await kuro(env, '/flow-scenes/longform-episode-01/s01', {
    method: 'PATCH', body: { prompt: 'prompt terbaru' },
  });
  assert.equal(patch.status, 200);
  const stalePut = await kuro(env, '/flow-scenes', {
    method: 'PUT',
    body: {
      baseRevision: 0,
      scenes: [{
        id: 's01', episodeId: 'longform-episode-01', chapterId: 'hook', order: 1,
        title: 'Adegan s01', durationSeconds: 8, prompt: 'prompt lama',
        updatedAt: PAST,
      }],
    },
  });
  assert.equal(stalePut.status, 200);
  assert.equal(env.TASKS_KV.read('flow-scenes')[0].prompt, 'prompt terbaru');
});

test('konkurensi satu isolate: dua tulis bersamaan tidak hilang', async () => {
  const env = makeEnv();
  env.TASKS_KV.seed('production-batches', [batchSeed('batch-a'), batchSeed('batch-b')]);
  env.TASKS_KV.seed('work-schedules', [
    { id: 'cek-1', title: 'Cek 1', employeeId: 'monitor', runAt: PAST, status: 'menunggu', result: '', updatedAt: PAST },
    { id: 'cek-2', title: 'Cek 2', employeeId: 'monitor', runAt: PAST, status: 'menunggu', result: '', updatedAt: PAST },
  ]);
  const session = await login(env);
  const results = await Promise.all([
    kuro(env, '/batches/batch-a', { method: 'PATCH', body: { stages: [{ key: 'naskah', note: 'catatan A' }] } }),
    kuro(env, '/batches/batch-b', { method: 'PATCH', body: { stages: [{ key: 'naskah', note: 'catatan B' }] } }),
    kuro(env, '/activity', {
      method: 'POST',
      body: { id: 'act-1', employeeId: 'animator', scope: 'batch', refId: 'batch-a', title: 'Mulai A', detail: '', status: 'dikerjakan' },
    }),
    kuro(env, '/activity', {
      method: 'POST',
      body: { id: 'act-2', employeeId: 'qc', scope: 'batch', refId: 'batch-b', title: 'Mulai B', detail: '', status: 'dikerjakan' },
    }),
    kuro(env, '/schedules/cek-1', { method: 'PATCH', body: { status: 'selesai', result: 'ok 1' } }),
    kuro(env, '/schedules/cek-2', { method: 'PATCH', body: { status: 'selesai', result: 'ok 2' } }),
    call(env, '/tasks', { method: 'POST', token: session, body: { id: 'task-1', employeeId: 'qc', title: 'Tugas satu', instruction: '' } }),
    call(env, '/tasks', { method: 'POST', token: session, body: { id: 'task-2', employeeId: 'qc', title: 'Tugas dua', instruction: '' } }),
  ]);
  assert.deepEqual(results.map((r) => r.status), [200, 200, 201, 201, 200, 200, 201, 201]);
  const batches = env.TASKS_KV.read('production-batches');
  assert.equal(batches.find((b) => b.id === 'batch-a').stages[0].note, 'catatan A');
  assert.equal(batches.find((b) => b.id === 'batch-b').stages[0].note, 'catatan B');
  assert.deepEqual(env.TASKS_KV.read('activity-log').map((e) => e.id).sort(), ['act-1', 'act-2']);
  assert.deepEqual(env.TASKS_KV.read('work-schedules').map((s) => s.result).sort(), ['ok 1', 'ok 2']);
  assert.deepEqual(env.TASKS_KV.read('tasks').map((t) => t.id).sort(), ['task-1', 'task-2']);
  // Revisi tersimpan di kunci terpisah dan naik per penulisan.
  const rev = env.TASKS_KV.read('rev:production-batches');
  assert.equal(rev.rev, 2);
  assert.ok(rev.hash && rev.token);
});

test('konkurensi antar-penulis: perubahan di antara baca dan tulis digabung ulang, bukan ditimpa', async () => {
  const env = makeEnv();
  env.TASKS_KV.seed('production-batches', [batchSeed('batch-a'), batchSeed('batch-b')]);
  // Simulasikan penulis lain (isolate/colo lain) yang menulis tepat
  // sesudah bacaan pertama kita, sebelum verifikasi pra-tulis:
  // batch-c muncul dan revisi melompat.
  let revReads = 0;
  env.TASKS_KV.onGet = async (key, kv) => {
    if (key !== 'rev:production-batches') return;
    revReads += 1;
    if (revReads === 2) {
      const current = kv.read('production-batches');
      kv.seed('production-batches', [...current, batchSeed('batch-c')]);
      kv.seed('rev:production-batches', { rev: 99, token: 'penulis-lain', hash: 'lain' });
    }
  };
  const patch = await kuro(env, '/batches/batch-a', {
    method: 'PATCH', body: { stages: [{ key: 'naskah', note: 'catatan kita' }] },
  });
  env.TASKS_KV.onGet = null;
  assert.equal(patch.status, 200);
  const batches = env.TASKS_KV.read('production-batches');
  assert.deepEqual(batches.map((b) => b.id).sort(), ['batch-a', 'batch-b', 'batch-c']);
  assert.equal(batches.find((b) => b.id === 'batch-a').stages[0].note, 'catatan kita');
  assert.equal(patch.data.revision, 100);
});

test('PUT basi dengan baseRevision digabung per id/updatedAt, tabrakan setara jadi 409', async () => {
  const env = makeEnv();
  env.TASKS_KV.seed('production-batches', [batchSeed('batch-a'), batchSeed('batch-b')]);
  const before = await kuro(env, '/batches');
  assert.equal(before.data.revision, 0);
  // Penulis lain mengubah batch-b sesudah kita membaca.
  await kuro(env, '/batches/batch-b', { method: 'PATCH', body: { notify: false } });

  const incomingA = batchSeed('batch-a', {
    label: 'Batch A diperbarui', updatedAt: '2026-06-01T00:00:00.000Z',
  });
  const merged = await kuro(env, '/batches', {
    method: 'PUT', body: { batches: [incomingA], baseRevision: before.data.revision },
  });
  assert.equal(merged.status, 200);
  assert.deepEqual(merged.data.batches.map((b) => b.id).sort(), ['batch-a', 'batch-b']);
  assert.equal(merged.data.batches.find((b) => b.id === 'batch-a').label, 'Batch A diperbarui');
  assert.equal(merged.data.batches.find((b) => b.id === 'batch-b').notify, false);

  // updatedAt sama tetapi isi berbeda pada basis basi: 409 jujur.
  const current = await kuro(env, '/batches');
  const conflictingA = {
    ...current.data.batches.find((b) => b.id === 'batch-a'),
    label: 'Label bertabrakan',
  };
  const conflict = await kuro(env, '/batches', {
    method: 'PUT', body: { batches: [conflictingA], baseRevision: 0 },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.error, 'conflict');
  assert.deepEqual(conflict.data.conflicts, ['batch-a']);
  // Data server tidak berubah oleh PUT yang ditolak.
  const after = await kuro(env, '/batches');
  assert.equal(after.data.batches.find((b) => b.id === 'batch-a').label, 'Batch A diperbarui');
});

test('activity scope system hanya boleh employeeId system', async () => {
  const env = makeEnv();
  const misattributed = await kuro(env, '/activity', {
    method: 'POST',
    body: {
      employeeId: 'long-form', scope: 'system', refId: '',
      title: 'Menunggu deploy Worker', detail: '', status: 'menunggu_konfirmasi',
    },
  });
  assert.equal(misattributed.status, 400);
  const proper = await kuro(env, '/activity', {
    method: 'POST',
    body: {
      employeeId: 'system', scope: 'system', refId: '',
      title: 'Menunggu deploy Worker', detail: '', status: 'menunggu_konfirmasi',
    },
  });
  assert.equal(proper.status, 201);
  assert.deepEqual(env.TASKS_KV.read('activity-log').map((e) => e.employeeId), ['system']);
});

test('pool dua akun Flow: batch membagi urut per jatah akun, cadangan bulanan hanya eksplisit, reroute antar akun', async () => {
  const env = makeEnv();
  const scenes = Array.from({ length: 12 }, (_, i) => flowSceneSeed(`s${i + 1}`, { order: i + 1 }));
  env.TASKS_KV.seed('flow-scenes', scenes);
  const session = await login(env);

  // AI Plus belum terhubung: batch hanya memakai akun channel (5 adegan).
  const batch1 = await call(env, '/flow-scenes/longform-episode-01/generate-cloud-priority', {
    method: 'POST', token: session, body: {},
  });
  assert.equal(batch1.status, 200);
  assert.equal(batch1.data.scenes.length, 5);
  assert.ok(batch1.data.allocations.every((a) => a.accountId === 'channel'));

  // Hubungkan AI Plus, batch berikutnya mengambil 5 adegan di akun itu.
  const connected = await kuro(env, '/kuro/flow-accounts/ai-plus/connected', {
    method: 'POST', body: { connected: true },
  });
  assert.equal(connected.status, 200);
  assert.equal(connected.data.accounts.find((a) => a.id === 'ai-plus').connected, true);
  const batch2 = await call(env, '/flow-scenes/longform-episode-01/generate-cloud-priority', {
    method: 'POST', token: session, body: {},
  });
  assert.equal(batch2.status, 200);
  assert.equal(batch2.data.scenes.length, 5);
  assert.ok(batch2.data.allocations.every((a) => a.accountId === 'ai-plus'));

  // Jatah harian dua akun habis: batch rutin ditolak, cadangan tidak tersentuh.
  const batch3 = await call(env, '/flow-scenes/longform-episode-01/generate-cloud-priority', {
    method: 'POST', token: session, body: {},
  });
  assert.equal(batch3.status, 409);
  const daily = await call(env, '/flow-scenes/longform-episode-01/s11/generate-cloud', {
    method: 'POST', token: session, body: {},
  });
  assert.equal(daily.status, 409);
  // Perintah eksplisit cadangan bulanan berhasil dan tercatat sumbernya.
  const reserve = await call(env, '/flow-scenes/longform-episode-01/s11/generate-cloud', {
    method: 'POST', token: session, body: { accountId: 'ai-plus', creditSource: 'bulanan_plus' },
  });
  assert.equal(reserve.status, 200);
  assert.equal(reserve.data.scene.cloudRequest.accountId, 'ai-plus');
  assert.equal(reserve.data.scene.cloudRequest.creditSource, 'bulanan_plus');
  const listed = await call(env, '/flow-scenes?episodeId=longform-episode-01', { token: session });
  const plus = listed.data.accounts.find((a) => a.id === 'ai-plus');
  assert.equal(plus.creditsUsedToday, 50);
  assert.equal(plus.reserveUsedThisMonth, 10);
  assert.equal(plus.reserveRemaining, 190);

  // Reroute: perintah s1 di channel gagal login, dialihkan ke AI Plus
  // hanya bila jatah hariannya cukup; di sini habis, jadi tetap gagal.
  const failNoSlot = await kuro(env, '/kuro/flow-scenes/longform-episode-01/s1/generate-cloud/fail', {
    method: 'POST', body: { note: 'login terhalang', reroute: true },
  });
  assert.equal(failNoSlot.data.scene.status, 'menunggu_generate');
  assert.equal(failNoSlot.data.scene.cloudRequest.status, 'gagal');

  // Env baru: channel penuh, AI Plus kosong, reroute berhasil satu kali.
  const env2 = makeEnv();
  env2.TASKS_KV.seed('flow-scenes', [
    flowSceneSeed('r1', {
      status: 'diminta_cloud',
      cloudRequest: {
        status: 'diminta', requestedAt: new Date().toISOString(), requestedBy: 'dashboard',
        creditEstimate: 10, model: 'Veo 3.1 Lite', durationSeconds: 8,
        accountId: 'channel', creditSource: 'harian', batchId: '',
        startedAt: null, finishedAt: null, failureNote: '',
      },
      decisions: [{
        decision: 'cloud_request', note: 'x', at: new Date().toISOString(),
        creditEstimate: 10, accountId: 'channel', creditSource: 'harian',
      }],
    }),
  ]);
  await kuro(env2, '/kuro/flow-accounts/ai-plus/connected', { method: 'POST', body: { connected: true } });
  const rerouted = await kuro(env2, '/kuro/flow-scenes/longform-episode-01/r1/generate-cloud/fail', {
    method: 'POST', body: { note: 'kredit akun channel ternyata habis', reroute: true },
  });
  assert.equal(rerouted.data.scene.status, 'diminta_cloud');
  assert.equal(rerouted.data.scene.cloudRequest.accountId, 'ai-plus');
  assert.equal(rerouted.data.scene.cloudRequest.status, 'diminta');
});

test('kuota Flow: perintah kemarin yang dieksekusi hari ini terhitung hari ini setelah selesai', async () => {
  // Kasus nyata 22 Des 2026: adegan 4 diminta hari sebelumnya,
  // digenerate hari ini; empat adegan lain diminta hari ini.
  // Total terpakai akun channel 50, sisa 0, walau adegan 4 sudah selesai.
  const env = makeEnv();
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const scene = (id, order, requestedMs) => flowSceneSeed(id, {
    order,
    status: 'terupload',
    cloudRequest: {
      status: 'selesai', requestedAt: iso(requestedMs), requestedBy: 'dashboard',
      creditEstimate: 10, model: 'Veo 3.1 Lite', durationSeconds: 8,
      accountId: 'channel', creditSource: 'harian', batchId: '',
      startedAt: iso(now - 60_000), finishedAt: iso(now - 30_000), failureNote: '',
    },
    decisions: [{
      decision: 'cloud_request', note: 'x', at: iso(requestedMs),
      creditEstimate: 10, accountId: 'channel', creditSource: 'harian',
    }],
  });
  env.TASKS_KV.seed('flow-scenes', [
    scene('kemarin', 1, now - 26 * 60 * 60 * 1000),
    scene('hari-ini-1', 2, now - 4 * 60 * 60 * 1000),
    scene('hari-ini-2', 3, now - 4 * 60 * 60 * 1000),
    scene('hari-ini-3', 4, now - 4 * 60 * 60 * 1000),
    scene('hari-ini-4', 5, now - 4 * 60 * 60 * 1000),
  ]);
  const session = await login(env);
  const listed = await call(env, '/flow-scenes?episodeId=longform-episode-01', { token: session });
  const channel = listed.data.accounts.find((a) => a.id === 'channel');
  assert.equal(channel.creditsUsedToday, 50);
  assert.equal(channel.remainingToday, 0);
});

// --- Hemat operasi KV -------------------------------------------------
// Penghitung operasi mock: baca (get), tulis (put), hapus (delete).
function countOps(env) {
  const kv = env.TASKS_KV;
  const ops = { get: 0, put: 0, delete: 0 };
  const origGet = kv.get.bind(kv);
  const origPut = kv.put.bind(kv);
  const origDelete = kv.delete.bind(kv);
  kv.get = async (...args) => { ops.get += 1; return origGet(...args); };
  kv.put = async (...args) => { ops.put += 1; return origPut(...args); };
  kv.delete = async (...args) => { ops.delete += 1; return origDelete(...args); };
  ops.reset = () => { ops.get = 0; ops.put = 0; ops.delete = 0; };
  return ops;
}

test('hemat KV polling: ETag 304 tanpa membaca data koleksi, /routine satu permintaan', async () => {
  const env = makeEnv();
  env.TASKS_KV.seed('tasks', [{ id: 't1', employeeId: 'animator', title: 'x', status: 'selesai' }]);
  env.TASKS_KV.seed('rev:tasks', { rev: 3, token: 'a', hash: 'h' });
  env.TASKS_KV.seed('longform-episodes', []);
  env.TASKS_KV.seed('rev:longform-episodes', { rev: 1, token: 'b', hash: 'h' });
  const session = await login(env);
  const ops = countOps(env);

  const first = await call(env, '/tasks', { token: session });
  assert.equal(first.status, 200);
  const etag = first.headers.get('ETag');
  assert.ok(etag);
  const firstGets = ops.get; // sesi + 2 rev + 2 data
  assert.equal(firstGets, 5);

  ops.reset();
  const second = await call(env, '/tasks', { token: session, headers: { 'If-None-Match': etag } });
  assert.equal(second.status, 304);
  assert.equal(ops.get, 3); // sesi + 2 rev, data tidak dibaca
  assert.equal(ops.put, 0);

  // /routine: empat koleksi dalam satu permintaan, 304 saat sama.
  const routine = await call(env, '/routine', { token: session });
  assert.equal(routine.status, 200);
  assert.ok(Array.isArray(routine.data.batches));
  assert.ok(Array.isArray(routine.data.episodes));
  ops.reset();
  const routineAgain = await call(env, '/routine', {
    token: session, headers: { 'If-None-Match': routine.headers.get('ETag') },
  });
  assert.equal(routineAgain.status, 304);
  assert.equal(ops.get, 5); // sesi + 4 rev saja (dulu 4 permintaan x 3 baca = 12)
});

test('hemat KV tulis: satu entri log = 2 tulis, tanpa audit rutin; duplikat dan sync sama = 0 tulis', async () => {
  const env = makeEnv();
  const ops = countOps(env);
  const entry = {
    employeeId: 'animator', scope: 'batch', refId: 'batch-x',
    title: 'Produksi dimulai', detail: 'detail', status: 'dikerjakan',
  };
  const added = await kuro(env, '/activity', { method: 'POST', body: entry });
  assert.equal(added.status, 201);
  // Dulu: activity (data+rev) + audit (data+rev) = 4 tulis.
  assert.equal(ops.put, 2);
  assert.equal(env.TASKS_KV.read('audit'), null);

  ops.reset();
  const duplicate = await kuro(env, '/activity', { method: 'POST', body: entry });
  assert.equal(duplicate.status, 201);
  assert.equal(ops.put, 0); // duplikat identik < 2 menit dilewati

  const schedules = [{
    id: 'cek-1', title: 'Cek pra-tayang', employeeId: 'monitor',
    runAt: '2026-12-23T04:00:00.000Z', status: 'menunggu', result: '',
    updatedAt: PAST,
  }];
  const sync1 = await kuro(env, '/schedules', { method: 'PUT', body: { schedules } });
  assert.equal(sync1.status, 200);
  ops.reset();
  const sync2 = await kuro(env, '/schedules', { method: 'PUT', body: { schedules } });
  assert.equal(sync2.status, 200);
  assert.equal(ops.put, 0); // sinkronisasi isi sama tidak menulis ulang
  assert.equal(sync2.data.revision, sync1.data.revision);
});

test('hemat KV audit: kejadian keamanan tetap diaudit, operasi rutin tidak', async () => {
  const env = makeEnv();
  const session = await login(env); // login_sukses diaudit
  const auditAfterLogin = env.TASKS_KV.read('audit');
  assert.equal(auditAfterLogin.length, 1);
  assert.equal(auditAfterLogin[0].event, 'login_sukses');
  const ops = countOps(env);
  const patched = await kuro(env, '/schedules/cek-1', {
    method: 'PATCH', body: { status: 'selesai', result: 'ok' },
  });
  assert.equal(patched.status, 404); // belum ada jadwal; tidak menulis apa pun
  assert.equal(ops.put, 0);
  assert.equal(env.TASKS_KV.read('audit').length, 1);
  assert.ok(session);
});
