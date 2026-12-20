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
