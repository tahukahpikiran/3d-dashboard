import '@fontsource/bricolage-grotesque/600.css';
import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';
import '@fontsource/public-sans/400.css';
import '@fontsource/public-sans/500.css';
import '@fontsource/public-sans/600.css';
import '@fontsource/public-sans/700.css';
import './styles.css';
import { employees, integrations, schedule } from './data/employees.js';
import { createOffice } from './three/officeScene.js';
import { createId, downloadJson, loadState, saveState } from './store.js';
import { dispatchTaskToBackend } from './adapters/aiAdapter.js';

const STATUS = {
  menunggu: 'Menunggu',
  dikerjakan: 'Dikerjakan',
  persetujuan: 'Butuh persetujuan',
  selesai: 'Selesai',
  gagal: 'Gagal',
};

const PRIORITY = { rendah: 'Rendah', normal: 'Normal', tinggi: 'Tinggi' };

let state = loadState();
let selectedEmployeeId = employees[0].id;
let taskFilter = 'semua';
let toastTimer;

const app = document.querySelector('#app');
app.innerHTML = `
  <header class="topbar">
    <div class="brand">
      <div class="brand-mark" aria-hidden="true"><span>TP</span></div>
      <div>
        <h1>Ruang produksi Tahukah Pikiran</h1>
        <p class="brand-note">Monitoring harian, antrean tugas, dan keputusan persetujuan.</p>
      </div>
    </div>
    <div class="topbar-actions">
      <span class="mode-pill" id="mode-pill"></span>
      <button class="button ghost" id="export-button" type="button">Export JSON</button>
      <label class="button ghost file-button">
        Import JSON
        <input id="import-input" type="file" accept="application/json" hidden />
      </label>
    </div>
  </header>

  <main class="page">
    <section class="stats" id="stats" aria-label="Ringkasan dashboard"></section>

    <section class="workspace-grid">
      <article class="card office-card">
        <div class="card-heading">
          <div>
            <h2>Meja kerja tim</h2>
          </div>
          <p class="hint">Seret untuk memutar. Scroll untuk zoom. Klik meja untuk memilih penanggung jawab.</p>
        </div>
        <div id="office" class="office" aria-label="Kantor 3D employee Tahukah Pikiran"></div>
        <div class="employee-chips" id="employee-chips"></div>
      </article>

      <aside class="card employee-panel" id="employee-panel"></aside>
    </section>

    <section class="lower-grid">
      <article class="card task-card">
        <div class="card-heading">
          <div>
            <h2>Antrean produksi</h2>
          </div>
          <select id="task-filter" aria-label="Filter status tugas">
            <option value="semua">Semua status</option>
            ${Object.entries(STATUS).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
          </select>
        </div>
        <div id="task-list" class="task-list"></div>
      </article>

      <div class="side-stack">
        <article class="card">
          <div class="card-heading">
            <div>
              <h2>Jadwal posting WIB</h2>
            </div>
          </div>
          <div id="schedule-list" class="schedule-list"></div>
        </article>

        <article class="card">
          <div class="card-heading">
            <div>
              <h2>Sumber data dan integrasi</h2>
            </div>
          </div>
          <div class="integration-list">
            ${integrations.map((item) => `
              <div class="integration">
                <div>
                  <strong>${item.name}</strong>
                  <p>${item.note}</p>
                </div>
                <span>${item.status}</span>
              </div>
            `).join('')}
          </div>
        </article>
      </div>
    </section>

    <section class="card evaluation-card">
      <div class="card-heading">
        <div>
          <h2>Evaluasi performa</h2>
        </div>
        <p class="hint">Data manual sampai API platform terhubung melalui backend.</p>
      </div>
      <div class="evaluation-grid">
        <form id="metric-form" class="metric-form">
          <label>Judul video<input name="title" required placeholder="Contoh: H23 Konformitas Asch" /></label>
          <label>Platform
            <select name="platform">
              <option>YouTube</option><option>TikTok</option><option>Facebook</option>
            </select>
          </label>
          <label>Jenis
            <select name="kind"><option>Utama</option><option>Part 2</option><option>Long-form</option></select>
          </label>
          <label>Views<input name="views" type="number" min="0" value="0" required /></label>
          <label>Likes<input name="likes" type="number" min="0" value="0" required /></label>
          <label>Komentar<input name="comments" type="number" min="0" value="0" required /></label>
          <label>Share/save<input name="shares" type="number" min="0" value="0" required /></label>
          <button class="button primary" type="submit">Simpan metrik</button>
        </form>
        <div>
          <div id="metric-summary" class="metric-summary"></div>
          <div id="metric-list" class="metric-list"></div>
        </div>
      </div>
    </section>
  </main>
  <div id="toast" class="toast" role="status" aria-live="polite"></div>
`;

const office = createOffice(document.querySelector('#office'), employees, selectEmployee);

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function employeeById(id) {
  return employees.find((employee) => employee.id === id) ?? employees[0];
}

function employeeStatus(employeeId) {
  const statuses = state.tasks.filter((task) => task.employeeId === employeeId).map((task) => task.status);
  for (const status of ['gagal', 'persetujuan', 'dikerjakan', 'menunggu']) {
    if (statuses.includes(status)) return status;
  }
  return 'siap';
}

function persist() {
  saveState(state);
}

function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3200);
}

function selectEmployee(employeeId) {
  selectedEmployeeId = employeeId;
  render();
}

function renderStats() {
  const counts = Object.fromEntries(Object.keys(STATUS).map((status) => [status, 0]));
  for (const task of state.tasks) counts[task.status] = (counts[task.status] ?? 0) + 1;
  const totalViews = state.metrics.reduce((sum, metric) => sum + Number(metric.views || 0), 0);

  document.querySelector('#stats').innerHTML = [
    ['Employee aktif', employees.length, '7 peran channel'],
    ['Tugas berjalan', counts.dikerjakan + counts.menunggu, `${counts.menunggu} menunggu`],
    ['Butuh persetujuan', counts.persetujuan, 'Keputusanmu diperlukan'],
    ['Selesai', counts.selesai, `${counts.gagal} gagal`],
    ['Views tercatat', totalViews.toLocaleString('id-ID'), `${state.metrics.length} catatan metrik`],
  ].map(([label, value, note]) => `
    <article class="stat-card">
      <span>${label}</span>
      <strong>${value}</strong>
      <small>${note}</small>
    </article>
  `).join('');
}

function renderEmployeeChips() {
  document.querySelector('#employee-chips').innerHTML = employees.map((employee) => `
    <button type="button" class="employee-chip ${employee.id === selectedEmployeeId ? 'active' : ''}" data-employee="${employee.id}">
      <span class="dot" style="background:${employee.color}"></span>
      ${employee.name} · ${employee.role}
    </button>
  `).join('');
}

function renderEmployeePanel() {
  const employee = employeeById(selectedEmployeeId);
  const status = employeeStatus(employee.id);
  const tasks = state.tasks.filter((task) => task.employeeId === employee.id);

  document.querySelector('#employee-panel').innerHTML = `
    <div class="employee-hero" style="--employee:${employee.color}; --accent:${employee.accent}">
      <div class="avatar" aria-hidden="true">${employee.name.slice(0, 1)}</div>
      <div>
        <p class="employee-role">${employee.role}</p>
        <h2>${employee.name}</h2>
        <span class="status status-${status}">${status === 'siap' ? 'Siap menerima tugas' : STATUS[status]}</span>
      </div>
    </div>

    <h3>Tanggung jawab</h3>
    <ul class="responsibilities">
      ${employee.responsibilities.map((item) => `<li>${item}</li>`).join('')}
    </ul>

    <h3>Beri tugas</h3>
    <div class="templates">
      ${employee.templates.map((template) => `<button type="button" data-template="${escapeHtml(template)}">${template}</button>`).join('')}
    </div>
    <form id="task-form" class="task-form">
      <label>Judul tugas
        <input name="title" required maxlength="120" placeholder="Apa yang harus dikerjakan?" />
      </label>
      <label>Instruksi detail
        <textarea name="instruction" rows="4" placeholder="Konteks, batasan, hasil yang diharapkan..."></textarea>
      </label>
      <label>Prioritas
        <select name="priority">
          <option value="rendah">Rendah</option>
          <option value="normal" selected>Normal</option>
          <option value="tinggi">Tinggi</option>
        </select>
      </label>
      <button class="button primary wide" type="submit">Kirim ke ${employee.name}</button>
    </form>

    <div class="mini-summary">
      <strong>${tasks.length}</strong>
      <span>tugas tercatat untuk ${employee.name}</span>
    </div>
  `;
}

function renderTasks() {
  const visible = state.tasks
    .filter((task) => taskFilter === 'semua' || task.status === taskFilter)
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  document.querySelector('#task-list').innerHTML = visible.length ? visible.map((task) => {
    const employee = employeeById(task.employeeId);
    return `
      <article class="task status-border-${task.status}">
        <div class="task-main">
          <div class="task-meta">
            <span class="employee-tag" style="--employee:${employee.color}">${employee.name} · ${employee.role}</span>
            <span>Prioritas ${PRIORITY[task.priority] ?? task.priority}</span>
            <time>${new Date(task.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</time>
          </div>
          <h3>${escapeHtml(task.title)}</h3>
          ${task.instruction ? `<p>${escapeHtml(task.instruction)}</p>` : ''}
          ${task.result ? `<div class="task-result"><strong>Hasil/catatan:</strong> ${escapeHtml(task.result)}</div>` : ''}
        </div>
        <div class="task-actions">
          <select data-task-status="${task.id}" aria-label="Ubah status ${escapeHtml(task.title)}">
            ${Object.entries(STATUS).map(([value, label]) => `<option value="${value}" ${task.status === value ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
          ${task.status === 'persetujuan' ? `
            <button type="button" class="button approve" data-approve="${task.id}">Setujui</button>
            <button type="button" class="button reject" data-reject="${task.id}">Minta revisi</button>
          ` : ''}
          <button type="button" class="icon-button" data-delete-task="${task.id}" aria-label="Hapus tugas">×</button>
        </div>
      </article>
    `;
  }).join('') : `
    <div class="empty-state">
      <strong>Belum ada tugas pada filter ini.</strong>
      <p>Pilih employee di kantor 3D, lalu kirim instruksi pertamamu.</p>
    </div>
  `;
}

function nextScheduleIndex() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  const now = hour * 60 + minute;
  const index = schedule.findIndex((item) => {
    const [itemHour, itemMinute] = item.time.split('.').map(Number);
    return itemHour * 60 + itemMinute > now;
  });
  return index === -1 ? 0 : index;
}

function renderSchedule() {
  const nextIndex = nextScheduleIndex();
  document.querySelector('#schedule-list').innerHTML = schedule.map((item, index) => `
    <div class="schedule-item ${index === nextIndex ? 'next' : ''}">
      <time>${item.time}</time>
      <div><strong>${item.label}</strong><span>${item.route}</span></div>
      ${index === nextIndex ? '<em>Berikutnya</em>' : ''}
    </div>
  `).join('');
}

function renderMetrics() {
  const totals = state.metrics.reduce((acc, metric) => {
    acc.views += Number(metric.views || 0);
    acc.likes += Number(metric.likes || 0);
    acc.comments += Number(metric.comments || 0);
    acc.shares += Number(metric.shares || 0);
    return acc;
  }, { views: 0, likes: 0, comments: 0, shares: 0 });
  const engagement = totals.views ? ((totals.likes + totals.comments + totals.shares) / totals.views) * 100 : 0;
  const best = [...state.metrics].sort((a, b) => Number(b.views) - Number(a.views))[0];

  document.querySelector('#metric-summary').innerHTML = state.metrics.length ? `
    <div><span>Total views</span><strong>${totals.views.toLocaleString('id-ID')}</strong></div>
    <div><span>Engagement rate</span><strong>${engagement.toFixed(2)}%</strong></div>
    <div><span>Terbaik saat ini</span><strong>${escapeHtml(best.title)}</strong><small>${best.platform} · ${Number(best.views).toLocaleString('id-ID')} views</small></div>
  ` : '<p class="empty-copy">Belum ada metrik. Catatan pertama akan menjadi dasar evaluasi, tanpa angka karangan.</p>';

  document.querySelector('#metric-list').innerHTML = state.metrics.slice().reverse().slice(0, 8).map((metric) => `
    <div class="metric-row">
      <div>
        <strong>${escapeHtml(metric.title)}</strong>
        <span>${metric.platform} · ${metric.kind}</span>
      </div>
      <div class="metric-numbers">
        <span>${Number(metric.views).toLocaleString('id-ID')} views</span>
        <span>${Number(metric.likes).toLocaleString('id-ID')} likes</span>
        <span>${Number(metric.comments).toLocaleString('id-ID')} komentar</span>
      </div>
      <button type="button" class="icon-button" data-delete-metric="${metric.id}" aria-label="Hapus metrik">×</button>
    </div>
  `).join('');
}

function render() {
  const backendUrl = import.meta.env.VITE_API_BASE_URL?.trim();
  document.querySelector('#mode-pill').textContent = backendUrl ? 'Backend terhubung via konfigurasi' : 'Mode lokal • localStorage';
  renderStats();
  renderEmployeeChips();
  renderEmployeePanel();
  renderTasks();
  renderSchedule();
  renderMetrics();
  office.select(selectedEmployeeId);
  office.setStatuses(Object.fromEntries(employees.map((employee) => [employee.id, employeeStatus(employee.id)])));
}

document.addEventListener('click', async (event) => {
  const employeeButton = event.target.closest('[data-employee]');
  if (employeeButton) selectEmployee(employeeButton.dataset.employee);

  const templateButton = event.target.closest('[data-template]');
  if (templateButton) {
    const titleInput = document.querySelector('#task-form [name="title"]');
    titleInput.value = templateButton.dataset.template;
    titleInput.focus();
  }

  const approveButton = event.target.closest('[data-approve]');
  if (approveButton) {
    const task = state.tasks.find((item) => item.id === approveButton.dataset.approve);
    if (task) {
      task.status = 'selesai';
      task.result = 'Disetujui dari dashboard.';
      task.updatedAt = new Date().toISOString();
      persist(); render(); showToast('Tugas disetujui dan ditandai selesai.');
    }
  }

  const rejectButton = event.target.closest('[data-reject]');
  if (rejectButton) {
    const task = state.tasks.find((item) => item.id === rejectButton.dataset.reject);
    if (task) {
      task.status = 'menunggu';
      task.result = 'Revisi diminta dari dashboard.';
      task.updatedAt = new Date().toISOString();
      persist(); render(); showToast('Tugas dikembalikan untuk revisi.');
    }
  }

  const deleteTaskButton = event.target.closest('[data-delete-task]');
  if (deleteTaskButton && confirm('Hapus tugas ini dari dashboard?')) {
    state.tasks = state.tasks.filter((task) => task.id !== deleteTaskButton.dataset.deleteTask);
    persist(); render();
  }

  const deleteMetricButton = event.target.closest('[data-delete-metric]');
  if (deleteMetricButton && confirm('Hapus catatan metrik ini?')) {
    state.metrics = state.metrics.filter((metric) => metric.id !== deleteMetricButton.dataset.deleteMetric);
    persist(); render();
  }
});

document.addEventListener('change', (event) => {
  if (event.target.id === 'task-filter') {
    taskFilter = event.target.value;
    renderTasks();
  }

  const statusSelect = event.target.closest('[data-task-status]');
  if (statusSelect) {
    const task = state.tasks.find((item) => item.id === statusSelect.dataset.taskStatus);
    if (task) {
      task.status = statusSelect.value;
      task.updatedAt = new Date().toISOString();
      persist(); render();
    }
  }
});

document.addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);

  if (form.id === 'task-form') {
    const employee = employeeById(selectedEmployeeId);
    const task = {
      id: createId('task'),
      employeeId: employee.id,
      title: String(data.get('title')).trim(),
      instruction: String(data.get('instruction') ?? '').trim(),
      priority: String(data.get('priority')),
      status: 'menunggu',
      result: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (!task.title) return;

    state.tasks.push(task);
    persist();
    render();
    showToast(`Tugas masuk antrean ${employee.name}.`);

    try {
      const dispatch = await dispatchTaskToBackend(task);
      if (dispatch?.message) showToast(dispatch.message);
    } catch (error) {
      task.status = 'gagal';
      task.result = error.message;
      task.updatedAt = new Date().toISOString();
      persist();
      render();
      showToast('Backend belum bisa menerima tugas. Tugas tetap tersimpan lokal.');
    }
  }

  if (form.id === 'metric-form') {
    state.metrics.push({
      id: createId('metric'),
      title: String(data.get('title')).trim(),
      platform: String(data.get('platform')),
      kind: String(data.get('kind')),
      views: Number(data.get('views')),
      likes: Number(data.get('likes')),
      comments: Number(data.get('comments')),
      shares: Number(data.get('shares')),
      createdAt: new Date().toISOString(),
    });
    persist();
    form.reset();
    render();
    showToast('Metrik tersimpan.');
  }
});

document.querySelector('#export-button').addEventListener('click', () => {
  downloadJson('tahukah-pikiran-dashboard-data.json', {
    exportedAt: new Date().toISOString(),
    ...state,
  });
});

document.querySelector('#import-input').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  try {
    const imported = JSON.parse(await file.text());
    if (!Array.isArray(imported.tasks) || !Array.isArray(imported.metrics)) throw new Error('Format tidak valid');
    state = { tasks: imported.tasks, metrics: imported.metrics };
    persist();
    render();
    showToast('Data dashboard berhasil diimpor.');
  } catch {
    showToast('File JSON tidak valid untuk dashboard ini.');
  } finally {
    event.target.value = '';
  }
});

render();
setInterval(renderSchedule, 60_000);
