/**
 * Satu derivasi status employee untuk semua permukaan dashboard:
 * dock employee, label + cincin status 3D, panel employee, badge
 * Log proses, dan baris "sedang dikerjakan".
 *
 * Sebelum modul ini tiap permukaan menurunkan status sendiri-sendiri
 * dan hasilnya bisa basi dua arah: tugas gagal lama mewarnai employee
 * selamanya walau pekerjaan berikutnya sudah selesai, entri log
 * "dikerjakan" lama tetap dihitung berjalan walau entri "selesai"
 * yang lebih baru sudah menutupnya, dan status menunggu_konfirmasi
 * (tahap batch/long-form) tidak terpetakan sama sekali.
 *
 * Modelnya membedakan dua jenis sinyal:
 * - Snapshot keadaan sekarang: tugas dan pekerjaan rutin. Statusnya
 *   berlaku sampai berubah, kecuali terbukti basi oleh aktivitas
 *   yang lebih baru (lihat aturan gugur di bawah).
 * - Riwayat: entri log proses. Entri "dikerjakan" adalah peristiwa
 *   mulai; ia hanya masih berjalan bila belum ditutup entri terminal
 *   (selesai/bermasalah/revisi/menunggu_konfirmasi) yang lebih baru
 *   untuk pekerjaan yang sama (scope+ref yang sama, atau judul sama
 *   bila ref kosong).
 *
 * Aturan gugur (anti-basi dua arah):
 * - Sinyal gagal/bermasalah gugur bila ada aktivitas selesai
 *   atau aktif (dikerjakan/persetujuan) yang lebih baru untuk
 *   employee yang sama: employee sudah bergerak maju. Sebaliknya
 *   kegagalan yang lebih baru dari penyelesaian terakhir tetap
 *   tampil gagal; penyelesaian lama tidak menutupinya.
 * - Sinyal revisi adalah status tampilannya sendiri, bukan gagal:
 *   video/tahap yang diminta revisi user dan sedang dikerjakan
 *   ulang tampil Revisi. Ia hanya gugur oleh penyelesaian atau
 *   persetujuan yang lebih baru (revisi selesai, kembali menunggu
 *   keputusan), bukan oleh pekerjaan ulang yang sedang berjalan.
 * - Sinyal snapshot aktif (dikerjakan/persetujuan) gugur bila entri
 *   terminal yang lebih baru menutup pekerjaan yang sama
 *   (scope+ref/judul sama), misalnya gerbang sudah disetujui tetapi
 *   snapshot tugas belum ikut berubah.
 * - Sinyal riwayat non-terminal (persetujuan/gagal dari log) gugur
 *   oleh aktivitas apa pun yang lebih baru untuk employee yang sama,
 *   karena log adalah sejarah, bukan keadaan sekarang.
 * - Persetujuan snapshot tidak gugur oleh penyelesaian pekerjaan
 *   lain: keputusan yang masih menunggu tetap menunggu.
 *
 * Status kanonik yang dihasilkan sama dengan yang sudah dikenal
 * tampilan: siap, menunggu, dikerjakan, persetujuan, revisi, gagal.
 * Prioritasnya gagal > revisi > persetujuan > dikerjakan > menunggu.
 * menunggu_konfirmasi terpetakan ke persetujuan. Pekerjaan rutin
 * berstatus menunggu adalah tahap masa depan, jadi tidak mewarnai
 * status (tetap dihitung sebagai pekerjaan rutin aktif di dock).
 *
 * Entri scope 'system' adalah pekerjaan sistem (deploy, audit,
 * perbaikan dashboard), bukan pekerjaan employee konten: entri
 * seperti itu tidak pernah mewarnai status, label, atau hitungan
 * pekerjaan employee, walau employeeId-nya salah tercatat ke
 * employee konten pada data lama. Ia tetap tampil di Log proses
 * global sebagai riwayat sistem.
 *
 * Hitungan tidak dobel: pekerjaan berjalan dihitung per kunci unik
 * employee+scope+ref (judul bila ref kosong), sehingga entri backend
 * dan entri turunan untuk pekerjaan yang sama terhitung sekali.
 */

/**
 * Entri log milik satu employee untuk tab Log per karakter.
 * Entri scope system tidak pernah masuk, termasuk data lama yang
 * salah atribusi ke employee konten; ia hanya tampil di Log
 * proses global sebagai riwayat sistem.
 */
export function employeeActivityEntries(entries = [], employeeId) {
  return (entries || []).filter(
    (entry) => entry && entry.employeeId === employeeId && entry.scope !== 'system',
  );
}

const CANONICAL = {
  siap: 'siap',
  menunggu: 'menunggu',
  dikerjakan: 'dikerjakan',
  persetujuan: 'persetujuan',
  menunggu_konfirmasi: 'persetujuan',
  selesai: 'selesai',
  tayang: 'selesai',
  terjadwal: 'selesai',
  gagal: 'gagal',
  bermasalah: 'gagal',
  revisi: 'revisi',
};

/** Petakan status mentah platform mana pun ke status kanonik, atau null. */
export function normalizeEmployeeStatus(raw) {
  return CANONICAL[raw] || null;
}

const TERMINAL_LOG = new Set(['selesai', 'bermasalah', 'revisi', 'menunggu_konfirmasi', 'gagal']);
const PRIORITY = ['gagal', 'revisi', 'persetujuan', 'dikerjakan', 'menunggu'];

function timeOf(value) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

export function normalizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.…]+$/, '')
    .trim();
}

/** Potong status singkat label karakter agar rapi dan terbaca di HP. */
export function shortActivityLabel(title) {
  let text = String(title || '').replace(/\s+/g, ' ').trim();
  // "Episode 1 · Tes adegan" / "H28-H32 · Produksi" -> bagian prosesnya.
  if (text.includes(' · ') && !/^Episode \d+/.test(text)) text = text.split(' · ').slice(1).join(' · ');
  text = text.replace(/\.$/, '');
  return text.length > 32 ? `${text.slice(0, 31).trimEnd()}…` : text;
}

function entryScopeRef(entry) {
  return entry?.refId ? `${entry.scope || ''}:${entry.refId}` : '';
}

/**
 * Apakah entri terminal menutup entri dikerjakan ini? Pekerjaan yang
 * sama dikenali dari scope+ref yang sama (tahap dalam satu batch /
 * episode berjalan berurutan per employee, jadi entri terminal
 * se-ref yang lebih baru menutup pekerjaan sebelumnya di ref itu)
 * atau judul yang sama bila salah satu ref kosong. Penyelesaian
 * pekerjaan lain (ref dan judul berbeda) tidak menutup apa pun,
 * jadi pekerjaan paralel tetap terlihat berjalan.
 */
function terminalCloses(terminal, work) {
  if (!terminal || !work || terminal === work) return false;
  if (terminal.employeeId !== work.employeeId) return false;
  if (!TERMINAL_LOG.has(terminal.status)) return false;
  const terminalAt = timeOf(terminal.at);
  const workAt = timeOf(work.at);
  if (terminalAt == null || workAt == null) return false;
  const sameRef = entryScopeRef(terminal) && entryScopeRef(terminal) === entryScopeRef(work);
  const sameTitle = normalizeTitle(terminal.title)
    && normalizeTitle(terminal.title) === normalizeTitle(work.title);
  if (sameRef && sameTitle) return terminalAt >= workAt;
  if (sameRef || sameTitle) return terminalAt > workAt;
  return false;
}

function workKey(entry) {
  const ref = entryScopeRef(entry);
  return ref
    ? `${entry.employeeId}|${ref}`
    : `${entry.employeeId}|judul:${normalizeTitle(entry.title)}`;
}

/**
 * Pekerjaan yang benar-benar masih berjalan menurut log: entri
 * dikerjakan yang belum ditutup entri terminal lebih baru untuk
 * pekerjaan yang sama, didedupe per kunci pekerjaan unik (entri
 * backend + turunan untuk pekerjaan sama terhitung sekali, yang
 * terbaru menang). Terbaru dulu.
 */
export function deriveCurrentWork(entries = [], { employeeId = '', scope = '', refId = '' } = {}) {
  const list = (entries || []).filter((entry) => entry && entry.employeeId);
  const terminals = list.filter((entry) => TERMINAL_LOG.has(entry.status));
  const openByKey = new Map();
  const sorted = list
    .filter((entry) => entry.status === 'dikerjakan')
    .sort((a, b) => (timeOf(b.at) ?? 0) - (timeOf(a.at) ?? 0));
  for (const entry of sorted) {
    if (employeeId && entry.employeeId !== employeeId) continue;
    if (employeeId && entry.scope === 'system') continue;
    if (scope && entry.scope !== scope) continue;
    if (refId && entry.refId !== refId) continue;
    if (terminals.some((terminal) => terminalCloses(terminal, entry))) continue;
    const key = workKey(entry);
    if (!openByKey.has(key)) openByKey.set(key, entry);
  }
  return [...openByKey.values()]
    .sort((a, b) => (timeOf(b.at) ?? 0) - (timeOf(a.at) ?? 0));
}

/** Jumlah pekerjaan berjalan unik, untuk badge Log proses. */
export function currentWorkCount(entries = [], filter = {}) {
  return deriveCurrentWork(entries, filter).length;
}

/** Entri dikerjakan yang masih terbuka untuk satu scope/ref. */
export function latestCurrentWork(entries = [], scope, refId) {
  return deriveCurrentWork(entries, { scope, refId })[0] || null;
}

/**
 * Ringkasan label backend hanya dipercaya bila tidak terbukti basi:
 * judulnya menunjuk pekerjaan yang sudah ditutup entri terminal,
 * atau ada entri terminal lebih baru dari waktu ringkasan.
 */
function summaryIsStale(summaryItem, employeeId, entries) {
  if (!summaryItem?.title) return true;
  const summaryAt = timeOf(summaryItem.at || summaryItem.updatedAt);
  const summaryTitle = normalizeTitle(summaryItem.title);
  const summaryShort = normalizeTitle(shortActivityLabel(summaryItem.title));
  for (const entry of entries) {
    if (entry.employeeId !== employeeId || !TERMINAL_LOG.has(entry.status)) continue;
    const entryTitle = normalizeTitle(entry.title);
    const entryShort = normalizeTitle(shortActivityLabel(entry.title));
    const sameWork = entryTitle === summaryTitle || entryShort === summaryShort
      || entryTitle === summaryShort || entryShort === summaryTitle;
    if (sameWork) {
      // Pekerjaan yang diringkas sudah punya entri penutup; ringkasan
      // hanya menang bila jelas lebih baru dari penutup itu.
      if (summaryAt == null || summaryAt <= (timeOf(entry.at) ?? 0)) return true;
    } else if (summaryAt != null && (timeOf(entry.at) ?? 0) > summaryAt) {
      return true;
    }
  }
  return false;
}

/**
 * Label status realtime per employee dari pekerjaan yang masih
 * terbuka; ringkasan backend mengisi hanya bila log belum memuat
 * pekerjaan terbukanya dan ringkasan tidak terbukti basi.
 */
export function activityLabelByEmployee(entries = [], summary = {}) {
  const labels = {};
  for (const entry of deriveCurrentWork(entries)) {
    if (entry.scope === 'system') continue;
    if (!labels[entry.employeeId]) labels[entry.employeeId] = shortActivityLabel(entry.title);
  }
  for (const [employeeId, item] of Object.entries(summary || {})) {
    if (labels[employeeId] || !item?.title || item.scope === 'system') continue;
    if (summaryIsStale(item, employeeId, entries || [])) continue;
    labels[employeeId] = shortActivityLabel(item.title);
  }
  return labels;
}

function routineSignals(employeeId, routine) {
  if (!routine) return [];
  const signals = [];
  const push = (item, kind, key, title, scopeRef) => {
    const status = normalizeEmployeeStatus(item.status);
    if (!status) return;
    signals.push({
      employeeId,
      status,
      rawStatus: item.status,
      at: timeOf(item.updatedAt),
      source: 'routine',
      kind,
      key,
      title,
      scopeRef,
      // Tahap/jadwal menunggu adalah pekerjaan masa depan: dihitung
      // aktif di dock, tetapi tidak mewarnai status employee.
      colorsStatus: !(kind !== 'task' && item.status === 'menunggu'),
      countsRoutine: !['selesai', 'terjadwal', 'tayang'].includes(item.status),
    });
  };
  for (const item of routine.schedules || []) {
    push(item, 'schedule', `schedule:${item.id}`, item.title, `schedule:${item.id}`);
  }
  for (const item of routine.stages || []) {
    push(
      item,
      'stage',
      `batch:${item.batchId}:${item.key}`,
      item.batchLabel ? `${item.batchLabel} · ${item.label}` : item.label,
      `batch:${item.batchId}`,
    );
  }
  for (const item of routine.longformStages || []) {
    push(
      item,
      'longform-stage',
      `longform:${item.episodeId}:${item.key}`,
      item.label,
      `longform:${item.episodeId}`,
    );
  }
  return signals;
}

function taskSignals(employeeId, tasks) {
  return (tasks || [])
    .filter((task) => task.employeeId === employeeId)
    .map((task) => ({
      employeeId,
      status: normalizeEmployeeStatus(task.status),
      rawStatus: task.status,
      at: timeOf(task.updatedAt || task.createdAt),
      source: 'task',
      kind: 'task',
      key: `task:${task.id}`,
      title: task.title,
      scopeRef: `task:${task.id}`,
      colorsStatus: true,
      countsRoutine: false,
    }))
    .filter((signal) => signal.status);
}

function activitySignals(employeeId, entries) {
  return (entries || [])
    .filter((entry) => entry.employeeId === employeeId && entry.scope !== 'system')
    .map((entry) => ({
      employeeId,
      status: normalizeEmployeeStatus(entry.status),
      rawStatus: entry.status,
      at: timeOf(entry.at),
      source: 'activity',
      kind: 'activity',
      key: `activity:${entry.id}`,
      title: entry.title,
      scopeRef: entryScopeRef(entry),
      colorsStatus: true,
      countsRoutine: false,
      entry,
    }))
    .filter((signal) => signal.status);
}

/**
 * Apakah sinyal ini sudah gugur oleh aktivitas yang lebih baru?
 * Lihat aturan gugur di kepala modul.
 */
function isSuperseded(signal, signals, entries) {
  if (signal.at == null) {
    // Tanpa waktu tidak bisa dibuktikan basi dari urutan; snapshot
    // tetap berlaku. Sinyal riwayat tanpa waktu juga dipertahankan
    // agar tidak menyembunyikan keadaan yang belum jelas.
    return false;
  }
  const newer = signals.filter((other) => other !== signal && other.at != null && other.at > signal.at);
  if (signal.status === 'gagal') {
    // Kegagalan lama gugur begitu employee menyelesaikan atau mulai
    // mengerjakan hal lain; kegagalan terbaru tetap tampil.
    return newer.some((other) => ['selesai', 'dikerjakan', 'persetujuan'].includes(other.status));
  }
  if (signal.status === 'revisi') {
    // Revisi yang sedang dikerjakan ulang tetap tampil Revisi
    // (prioritasnya di atas dikerjakan); ia baru gugur bila ada
    // penyelesaian atau persetujuan yang lebih baru.
    return newer.some((other) => ['selesai', 'persetujuan'].includes(other.status));
  }
  if (signal.source === 'activity' && signal.status === 'persetujuan') {
    // Persetujuan dari riwayat gugur oleh aktivitas berikutnya;
    // persetujuan snapshot (tugas/tahap) tidak.
    return newer.length > 0;
  }
  if (signal.status === 'dikerjakan' || signal.status === 'persetujuan') {
    // Snapshot aktif yang pekerjaannya sudah ditutup entri terminal
    // lebih baru adalah snapshot basi.
    const asWork = {
      employeeId: signal.employeeId,
      title: signal.title,
      at: signal.at,
      scope: signal.scopeRef?.split(':')[0] || '',
      refId: signal.scopeRef?.split(':').slice(1).join(':') || '',
    };
    return (entries || []).some((entry) => terminalCloses(entry, asWork));
  }
  return false;
}

/**
 * Keadaan satu employee: status kanonik, label pekerjaan berjalan,
 * entri pekerjaan berjalan untuk baris ringkas, dan hitungan unik
 * untuk badge dock/Log. Semua permukaan membaca hasil yang sama.
 */
export function deriveEmployeeState({
  employeeId,
  tasks = [],
  routine = null,
  activityEntries = [],
  summaryItem = null,
} = {}) {
  const entries = activityEntries || [];
  const openWork = deriveCurrentWork(entries, { employeeId });
  const summaryValid = Boolean(summaryItem?.title) && summaryItem.scope !== 'system'
    && !summaryIsStale(summaryItem, employeeId, entries);
  const summaryWork = !openWork.length && summaryValid
    ? {
      id: `summary-${employeeId}`,
      employeeId,
      title: summaryItem.title,
      detail: '',
      at: summaryItem.at || summaryItem.updatedAt || null,
      status: 'dikerjakan',
      scope: 'system',
      refId: '',
      fromSummary: true,
    }
    : null;
  const currentWork = openWork[0] || summaryWork;
  const openWorkCount = openWork.length + (summaryWork ? 1 : 0);

  const signals = [
    ...taskSignals(employeeId, tasks),
    ...routineSignals(employeeId, routine),
    ...activitySignals(employeeId, entries),
  ];
  if (summaryWork) {
    signals.push({
      employeeId,
      status: 'dikerjakan',
      rawStatus: 'dikerjakan',
      at: timeOf(summaryWork.at),
      source: 'summary',
      kind: 'summary',
      key: `summary:${employeeId}`,
      title: summaryWork.title,
      scopeRef: '',
      colorsStatus: true,
      countsRoutine: false,
    });
  }
  // Entri dikerjakan yang sudah tertutup tidak mewarnai status;
  // yang masih terbuka sudah terwakili openWork, tetapi sinyalnya
  // tetap dipakai agar urutan waktu kegagalan bisa dinilai.
  const openIds = new Set(openWork.map((entry) => entry.id));
  const current = signals.filter((signal) => {
    if (!signal.colorsStatus) return false;
    if (signal.source === 'activity' && signal.status === 'dikerjakan') {
      return openIds.has(signal.entry.id);
    }
    if (signal.status === 'selesai') return false;
    return !isSuperseded(signal, signals, entries);
  });
  const status = PRIORITY.find((candidate) => current.some((signal) => signal.status === candidate))
    || 'siap';

  const routineKeys = new Set();
  let routineActiveCount = 0;
  for (const signal of signals) {
    if (signal.source !== 'routine' || !signal.countsRoutine) continue;
    if (routineKeys.has(signal.key)) continue;
    routineKeys.add(signal.key);
    if (isSuperseded(signal, signals, entries)) continue;
    routineActiveCount += 1;
  }

  return {
    status,
    label: currentWork ? shortActivityLabel(currentWork.title) : '',
    currentWork,
    currentWorkCount: openWorkCount,
    routineActiveCount,
  };
}

/** Keadaan semua employee sekaligus, kunci id employee. */
export function deriveEmployeeStates({
  employeeIds = [],
  tasks = [],
  routineByEmployee = {},
  activityEntries = [],
  activitySummary = {},
} = {}) {
  return Object.fromEntries(employeeIds.map((employeeId) => [
    employeeId,
    deriveEmployeeState({
      employeeId,
      tasks,
      routine: routineByEmployee[employeeId] || null,
      activityEntries,
      summaryItem: activitySummary?.[employeeId] || null,
    }),
  ]));
}
