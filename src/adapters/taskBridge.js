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
  try { return JSON.parse(localStorage.getItem(CONFIG_KEY)) || {}; } catch { return {}; }
}
export function saveBackendConfig(config) {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}
export function backendReady(config) {
  return Boolean(config?.url?.trim() && config?.passphrase?.trim());
}
async function backendFetch(config, path, options = {}) {
  const response = await fetch(`${config.url.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.passphrase}`, ...(options.headers || {}) },
  });
  if (!response.ok) throw new Error(`Backend menolak (${response.status})`);
  return response.json();
}
export async function fetchBackendTasks(config) {
  const data = await backendFetch(config, '/tasks');
  return Array.isArray(data.tasks) ? data.tasks : [];
}
export async function postBackendTask(config, task) {
  return backendFetch(config, '/tasks', { method: 'POST', body: JSON.stringify(task) });
}
