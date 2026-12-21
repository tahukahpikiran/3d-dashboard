const REPO = 'tahukahpikiran/3d-dashboard';

export async function fetchRemoteTasks() {
  const response = await fetch(`${import.meta.env.BASE_URL}tasks.json`, { cache: 'no-store' });
  if (!response.ok) return [];
  const data = await response.json();
  return Array.isArray(data.tasks) ? data.tasks : [];
}

export function buildIssueUrl(task, employee) {
  const title = `[Dashboard] ${employee.name}: ${task.title}`;
  const body = [
    'Tugas dari dashboard Tahukah Pikiran.',
    '',
    `- ID tugas: ${task.id}`,
    `- Employee: ${employee.name} (${employee.role})`,
    `- Employee ID: ${employee.id}`,
    `- Prioritas: ${task.priority}`,
    '',
    '## Instruksi',
    task.instruction || '(tidak ada instruksi tambahan)',
    '',
    '---',
    'Kuro: kerjakan tugas ini, lalu tulis status dan hasilnya ke public/tasks.json dan tutup issue ini dengan komentar ringkasan.',
  ].join('\n');
  const params = new URLSearchParams({ title, body });
  return `https://github.com/${REPO}/issues/new?${params.toString()}`;
}

const CONFIG_KEY = 'tahukah-task-backend';
export function loadBackendConfig() {
  try {
    const config = JSON.parse(localStorage.getItem(CONFIG_KEY)) || {};
    if (config.passphrase) {
      // Migrasi config lama: kata sandi tidak lagi disimpan, harus login ulang.
      const migrated = { url: config.url || '' };
      localStorage.setItem(CONFIG_KEY, JSON.stringify(migrated));
      return migrated;
    }
    return config;
  } catch { return {}; }
}
export function saveBackendConfig(config) {
  const { url, token, expiresAt } = config || {};
  localStorage.setItem(CONFIG_KEY, JSON.stringify({ url, token, expiresAt }));
}
export function backendReady(config) {
  return Boolean(config?.url?.trim() && config?.token?.trim()
    && (!config.expiresAt || new Date(config.expiresAt).getTime() > Date.now()));
}
async function backendFetch(config, path, options = {}) {
  const response = await fetch(`${config.url.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.token}`, ...(options.headers || {}) },
  });
  if (!response.ok) throw new Error(`Backend menolak (${response.status})`);
  return response.json();
}
export async function loginBackend(url, passphrase) {
  const base = url.trim().replace(/\/$/, '');
  const response = await fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passphrase }),
  });
  if (response.status === 429) throw new Error('Terlalu banyak percobaan gagal. Login dikunci sementara, coba lagi nanti.');
  if (!response.ok) throw new Error('Login gagal. Periksa URL Worker dan kata sandinya.');
  const data = await response.json();
  return { url: base, token: data.token, expiresAt: data.expiresAt };
}
export async function logoutBackend(config, all = false) {
  try { await backendFetch(config, all ? '/logout-all' : '/logout', { method: 'POST' }); } catch { /* sesi lokal tetap dibuang */ }
  return { url: config?.url || '' };
}
export async function fetchBackendTasks(config) {
  const data = await backendFetch(config, '/tasks');
  return Array.isArray(data.tasks) ? data.tasks : [];
}
export async function postBackendTask(config, task) {
  return backendFetch(config, '/tasks', { method: 'POST', body: JSON.stringify(task) });
}

/** Persetujuan tugas sensitif dari dashboard; hanya sesi login yang boleh. */
export async function decideBackendTask(config, taskId, decision) {
  return backendFetch(config, `/tasks/${encodeURIComponent(taskId)}/${decision}`, { method: 'POST' });
}

/** Ambil lampiran hasil sebagai blob; token sesi tidak masuk URL. */
export async function fetchAttachmentBlob(config, attachmentKey) {
  if (!backendReady(config)) throw new Error('Login dulu di menu Data untuk melihat hasil tugas.');
  const response = await fetch(
    `${config.url.replace(/\/$/, '')}/attachments/${encodeURIComponent(attachmentKey)}`,
    { headers: { Authorization: `Bearer ${config.token}` } },
  );
  if (!response.ok) {
    throw new Error(response.status === 404
      ? 'Lampiran hasil tidak ditemukan di backend. Worker mungkin belum diperbarui atau file belum diunggah.'
      : `Lampiran hasil belum bisa dimuat (${response.status}).`);
  }
  return response.blob();
}
