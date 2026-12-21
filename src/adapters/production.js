/**
 * Papan proses produksi batch 5 hari.
 * Batch dan preview video final hanya terbaca dengan sesi login dashboard;
 * token sesi dikirim lewat header Authorization, tidak pernah di URL.
 */
import { backendReady } from './taskBridge.js';

async function productionFetch(config, path, options = {}) {
  const response = await fetch(`${config.url.replace(/\/$/, '')}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.token}`,
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.message || `Backend menolak (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function fetchBatches(config) {
  if (!backendReady(config)) return null;
  return productionFetch(config, '/batches');
}

/** Konfirmasi akhir video final; hanya sesi login yang boleh. */
export async function decideBatchVideo(config, batchId, videoId, decision, note = '') {
  const path = `/batches/${encodeURIComponent(batchId)}/videos/${encodeURIComponent(videoId)}/${decision}`;
  return productionFetch(config, path, {
    method: 'POST',
    body: decision === 'revise' ? JSON.stringify({ note }) : undefined,
  });
}

/** Ambil preview sebagai blob agar token tidak masuk URL pemutar. */
export async function fetchPreviewObjectUrl(config, previewKey) {
  const response = await fetch(
    `${config.url.replace(/\/$/, '')}/preview/${encodeURIComponent(previewKey)}`,
    { headers: { Authorization: `Bearer ${config.token}` } },
  );
  if (!response.ok) throw new Error(`Preview belum bisa dimuat (${response.status})`);
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function fetchLongform(config) {
  if (!backendReady(config)) return null;
  return productionFetch(config, '/longform');
}

/** Keputusan gerbang long-form (gaya/final); hanya sesi login yang boleh. */
export async function decideLongformGate(config, episodeId, stageKey, decision, note = '') {
  const path = `/longform/${encodeURIComponent(episodeId)}/gates/${encodeURIComponent(stageKey)}/${decision}`;
  return productionFetch(config, path, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export const LONGFORM_GATE_KEYS = ['persetujuan_gaya', 'konfirmasi_final'];

/**
 * Satu keputusan, satu gerbang: tugas produksi yang terhubung episode
 * long-form tidak punya tombol persetujuan sendiri. Kartunya hanya
 * menautkan ke gerbang Persetujuan gaya / Konfirmasi final di tab
 * Long-form, dan keputusan gerbang menyinkronkan status tugasnya.
 */
export function longformEpisodeForTask(task, episodes) {
  if (!task || !episodes?.length) return null;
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
      return idNumber && Number(idNumber[1]) === Number(episodeNumber[1]);
    });
    if (byNumber) return byNumber;
  }
  if (task.employeeId === 'long-form' && /long-?form|episode/.test(text) && episodes.length === 1) {
    return episodes[0];
  }
  return null;
}

export function isGateManagedTask(task, episodes) {
  return Boolean(task?.gateManaged || longformEpisodeForTask(task, episodes));
}

export function pendingGateForTask(task, episodes) {
  const episode = longformEpisodeForTask(task, episodes);
  const gate = episode?.stages?.find(
    (stage) => LONGFORM_GATE_KEYS.includes(stage.key) && stage.status === 'menunggu_konfirmasi',
  );
  return gate ? { episode, gate } : null;
}

/**
 * Adegan Google Flow. Flow tidak punya API resmi, jadi dashboard
 * menyiapkan prompt, mencatat perintah generate serba cloud untuk Kuro
 * (eksekusi di browser cloud Kuro, bukan script di dashboard), dan
 * menerima klip hasil generate manual user sebagai jalur cadangan.
 * Semua panggilan memakai sesi login; token tidak di URL.
 */
export const GOOGLE_FLOW_URL = 'https://labs.google/fx/tools/flow';

export async function fetchFlowScenes(config, episodeId) {
  if (!backendReady(config)) return null;
  return productionFetch(config, `/flow-scenes?episodeId=${encodeURIComponent(episodeId)}`);
}

/** Upload klip MP4 hasil Flow ke slot adegan; maks 24MB, dicek Worker. */
export async function uploadFlowClip(config, episodeId, sceneId, file) {
  const path = `/flow-scenes/${encodeURIComponent(episodeId)}/${encodeURIComponent(sceneId)}/upload`;
  const response = await fetch(`${config.url.replace(/\/$/, '')}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'video/mp4',
      Authorization: `Bearer ${config.token}`,
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.message || `Upload ditolak backend (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

/** Catat link Share Flow sebagai metadata cadangan; tidak di-fetch. */
export async function saveFlowShareLink(config, episodeId, sceneId, url) {
  const path = `/flow-scenes/${encodeURIComponent(episodeId)}/${encodeURIComponent(sceneId)}/share-link`;
  return productionFetch(config, path, {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export const FLOW_CLOUD_CREDIT_PER_SCENE = 10;
export const FLOW_CLOUD_DAILY_CREDIT_CAP = 50;

/**
 * Perintah generate serba cloud per adegan. Klik ini adalah persetujuan
 * pemakaian kredit Flow user (estimasi Veo 3.1 Lite 8 detik = 10 kredit);
 * backend menolak perintah dobel dan perintah melewati 50 kredit/hari.
 */
export async function requestFlowCloudGenerate(config, episodeId, sceneId) {
  const path = `/flow-scenes/${encodeURIComponent(episodeId)}/${encodeURIComponent(sceneId)}/generate-cloud`;
  return productionFetch(config, path, { method: 'POST', body: JSON.stringify({}) });
}

/** Batalkan perintah cloud yang belum mulai dikerjakan Kuro. */
export async function cancelFlowCloudGenerate(config, episodeId, sceneId) {
  const path = `/flow-scenes/${encodeURIComponent(episodeId)}/${encodeURIComponent(sceneId)}/generate-cloud/cancel`;
  return productionFetch(config, path, { method: 'POST', body: JSON.stringify({}) });
}

/**
 * Perintah cloud dianggap aktif dari status adegan ATAU status
 * cloudRequest-nya, supaya upload manual tidak diam-diam membatalkan
 * perintah yang masih diminta/dikerjakan walau salah satu field belum
 * sinkron. Dipakai UI untuk konfirmasi eksplisit sebelum upload.
 */
export function hasActiveFlowCloudRequest(scene) {
  return ['diminta_cloud', 'dikerjakan_cloud'].includes(scene?.status)
    || ['diminta', 'dikerjakan'].includes(scene?.cloudRequest?.status);
}

/**
 * Adegan yang diambil batch berikutnya: hanya yang masih
 * menunggu_generate dan belum punya klip, berurutan dari order
 * terkecil (tidak melompati adegan order kecil), sebanyak yang muat
 * dalam sisa batas kredit hari ini.
 */
export function flowNextBatchScenes(scenes, remainingCredit = FLOW_CLOUD_DAILY_CREDIT_CAP) {
  const maxScenes = Math.floor(
    Math.max(0, Number(remainingCredit) || 0) / FLOW_CLOUD_CREDIT_PER_SCENE,
  );
  if (!maxScenes) return [];
  return [...(scenes || [])]
    .filter((scene) => scene?.status === 'menunggu_generate' && !scene.clip)
    .sort((a, b) => ((a.order ?? 999) - (b.order ?? 999))
      || String(a.id || '').localeCompare(String(b.id || '')))
    .slice(0, maxScenes);
}

/**
 * Perintah batch adegan berikutnya berurutan yang masih menunggu
 * generate tanpa klip, dalam sisa batas kredit. Endpoint sama dengan
 * batch lama; semantik pemilihannya yang berubah di backend.
 */
export async function requestFlowCloudNextBatch(config, episodeId) {
  const path = `/flow-scenes/${encodeURIComponent(episodeId)}/generate-cloud-priority`;
  return productionFetch(config, path, { method: 'POST', body: JSON.stringify({}) });
}

/** Alias nama lama agar pemanggil lama tidak putus; endpoint sama. */
export const requestFlowCloudPriorityBatch = requestFlowCloudNextBatch;

/**
 * Satu label status turunan per adegan dari status + cloudRequest,
 * supaya UI tidak pernah menampilkan dua keadaan yang bertentangan
 * (mis. "menunggu generate" sekaligus "gagal"). Kegagalan perintah
 * terakhir hanya jadi catatan, bukan status utama, dan tombol
 * Generate tersedia lagi selama tidak ada perintah aktif.
 */
export function flowSceneDisplayStatus(scene) {
  const request = scene?.cloudRequest || null;
  const failedNote = request?.status === 'gagal' ? (request.failureNote || '') : '';
  const base = {
    active: false,
    canGenerate: false,
    canCancel: false,
    failedNote,
  };
  switch (scene?.status) {
    case 'diminta_cloud':
      return { ...base, key: 'diminta_cloud', label: 'Menunggu Kuro mulai', active: true, canCancel: true };
    case 'dikerjakan_cloud':
      return { ...base, key: 'dikerjakan_cloud', label: 'Sedang digenerate', active: true };
    case 'terupload':
      return { ...base, key: 'terupload', label: 'Menunggu keputusanmu' };
    case 'disetujui':
      return { ...base, key: 'disetujui', label: 'Disetujui' };
    case 'generate_ulang':
      return { ...base, key: 'generate_ulang', label: 'Generate ulang diminta', canGenerate: true };
    case 'menunggu_generate':
    default:
      return { ...base, key: 'menunggu_generate', label: 'Menunggu generate', canGenerate: true };
  }
}

const wibDateKey = (date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

/**
 * Estimasi kredit perintah cloud hari ini (WIB), rumus yang sama
 * persis dengan backend: hitung dari riwayat keputusan cloud_request
 * hari ini per adegan (perintah berulang pada adegan yang sama tetap
 * terhitung, bukan hanya cloudRequest terakhir), perintah yang
 * dibatalkan lewat cloud_cancel tidak dihitung, yang gagal tetap
 * dihitung karena kredit mungkin sudah terpakai. Perintah aktif
 * (diminta/dikerjakan) dari hari sebelumnya ikut batas hari ini
 * karena generate-nya baru berjalan sekarang.
 */
export function flowCreditOrderedToday(scenes, now = new Date()) {
  const today = wibDateKey(now);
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
      if (!Number.isNaN(at.getTime()) && wibDateKey(at) === today) {
        total += Number(item.creditEstimate) || FLOW_CLOUD_CREDIT_PER_SCENE;
      }
    }
    const request = scene?.cloudRequest;
    if (!request?.requestedAt) continue;
    const requested = new Date(request.requestedAt);
    if (Number.isNaN(requested.getTime())) continue;
    const requestedDay = wibDateKey(requested);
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

/** Keputusan per adegan: approve atau regenerate; hanya sesi login. */
export async function decideFlowScene(config, episodeId, sceneId, decision, note = '') {
  const path = `/flow-scenes/${encodeURIComponent(episodeId)}/${encodeURIComponent(sceneId)}/${decision}`;
  return productionFetch(config, path, {
    method: 'POST',
    body: JSON.stringify({ note }),
  });
}

export function pendingLongformGateCount(episodes) {
  return (episodes || []).reduce(
    (total, episode) => total + (episode.stages || []).filter(
      (stage) => LONGFORM_GATE_KEYS.includes(stage.key) && stage.status === 'menunggu_konfirmasi',
    ).length,
    0,
  );
}

export function pendingConfirmationCount(batches) {
  return (batches || []).reduce(
    (total, batch) => total + (batch.videos || []).filter(
      (video) => video.status === 'menunggu_konfirmasi',
    ).length,
    0,
  );
}

export async function fetchActivity(config, { limit = 100, employeeId = '' } = {}) {
  if (!backendReady(config)) return null;
  const params = new URLSearchParams({ limit: String(Math.min(limit, 200)) });
  if (employeeId) params.set('employeeId', employeeId);
  return productionFetch(config, `/activity?${params.toString()}`);
}

const derivedStatus = (status) => ({
  dikerjakan: 'dikerjakan',
  selesai: 'selesai',
  menunggu_konfirmasi: 'menunggu_konfirmasi',
  revisi: 'revisi',
  bermasalah: 'bermasalah',
  gagal: 'bermasalah',
  terjadwal: 'info',
  tayang: 'selesai',
  menunggu: 'info',
  persetujuan: 'menunggu_konfirmasi',
}[status] || 'info');

/**
 * Log turunan dari data yang sudah terbaca dashboard (tugas, tahap
 * batch/long-form, jadwal cek). Dipakai sebelum backend /activity
 * aktif, dan digabung tanpa duplikat kasar sesudahnya.
 */
export function deriveActivityLog({ tasks = [], batches = [], episodes = [], schedules = [] }) {
  const entries = [];
  const push = (entry) => {
    if (!entry.at || Number.isNaN(new Date(entry.at).getTime())) return;
    entries.push({ detail: '', refId: '', ...entry, derived: true });
  };
  for (const task of tasks) {
    if (!['dikerjakan', 'selesai', 'persetujuan', 'gagal'].includes(task.status)) continue;
    push({
      id: `derived-task-${task.id}`,
      at: task.updatedAt || task.createdAt,
      employeeId: task.employeeId,
      scope: 'task',
      refId: task.id,
      title: task.title,
      detail: task.result || task.instruction || '',
      status: derivedStatus(task.status),
      attachments: task.resultAttachments || [],
    });
  }
  for (const batch of batches) {
    for (const stage of batch.stages || []) {
      if (stage.status === 'menunggu' && !stage.note) continue;
      push({
        id: `derived-batch-${batch.id}-${stage.key}`,
        at: stage.updatedAt,
        employeeId: stage.employeeId,
        scope: 'batch',
        refId: batch.id,
        title: `${batch.label} · ${stage.label}`,
        detail: stage.note || '',
        status: derivedStatus(stage.status),
      });
    }
    for (const video of batch.videos || []) {
      if (!['menunggu_konfirmasi', 'revisi'].includes(video.status)) continue;
      push({
        id: `derived-batch-video-${batch.id}-${video.id}`,
        at: video.updatedAt,
        employeeId: 'qc',
        scope: 'batch',
        refId: batch.id,
        title: `${batch.label} · Video ${video.code}${video.part === 2 ? ' Part 2' : ''}`,
        detail: video.revisionNote || video.title || video.topic || '',
        status: derivedStatus(video.status),
      });
    }
  }
  for (const episode of episodes) {
    for (const stage of episode.stages || []) {
      if (stage.status === 'menunggu' && !stage.note) continue;
      push({
        id: `derived-longform-${episode.id}-${stage.key}`,
        at: stage.updatedAt,
        employeeId: (stage.employeeIds || [stage.employeeId])[0],
        scope: 'longform',
        refId: episode.id,
        title: `${episode.code || 'Long-form'} · ${stage.label}`,
        detail: stage.revisionNote || stage.note || '',
        status: derivedStatus(stage.status),
        attachments: stage.attachments || [],
      });
      for (const decision of stage.decisions || []) {
        push({
          id: `derived-longform-decision-${episode.id}-${stage.key}-${decision.at}`,
          at: decision.at,
          employeeId: 'user',
          scope: 'longform',
          refId: episode.id,
          title: decision.decision === 'approve'
            ? `${stage.label} disetujui`
            : `Revisi diminta pada ${stage.label}`,
          detail: decision.note || episode.title || '',
          status: decision.decision === 'approve' ? 'selesai' : 'revisi',
        });
      }
    }
    for (const chapter of episode.chapters || []) {
      if (!['dikerjakan', 'revisi', 'bermasalah'].includes(chapter.status)) continue;
      push({
        id: `derived-longform-chapter-${episode.id}-${chapter.id}`,
        at: chapter.updatedAt,
        employeeId: 'animator',
        scope: 'longform',
        refId: episode.id,
        title: `${episode.code || 'Long-form'} · Bab ${chapter.title}`,
        detail: chapter.note || '',
        status: derivedStatus(chapter.status),
        attachments: chapter.attachments || [],
      });
    }
  }
  for (const schedule of schedules) {
    if (schedule.status === 'menunggu' && !schedule.result) {
      push({
        id: `derived-schedule-${schedule.id}`,
        at: schedule.runAt,
        employeeId: schedule.employeeId,
        scope: 'schedule',
        refId: schedule.id,
        title: schedule.title,
        detail: 'Terjadwal, belum berjalan.',
        status: 'info',
      });
      continue;
    }
    push({
      id: `derived-schedule-${schedule.id}`,
      at: schedule.updatedAt || schedule.runAt,
      employeeId: schedule.employeeId,
      scope: 'schedule',
      refId: schedule.id,
      title: schedule.title,
      detail: schedule.result || '',
      status: derivedStatus(schedule.status),
    });
  }
  return entries;
}

/** Gabung log backend + turunan; entri backend menang atas duplikat kasar. */
export function mergeActivityLog(backendEntries = [], derivedEntries = []) {
  const keyOf = (entry) => [
    entry.scope, entry.refId || '', entry.status,
    String(entry.title || '').toLowerCase().replace(/\s+/g, ' ').trim(),
  ].join('|');
  const seen = new Set();
  const merged = [];
  for (const entry of [...backendEntries, ...derivedEntries]) {
    const key = keyOf(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
  }
  return merged
    .filter((entry) => entry.at && !Number.isNaN(new Date(entry.at).getTime()))
    .sort((a, b) => new Date(b.at) - new Date(a.at));
}

/** Entri dikerjakan terbaru untuk satu scope/ref, untuk baris ringkas. */
export function latestCurrentWork(entries = [], scope, refId) {
  return entries.find(
    (entry) => entry.scope === scope && entry.status === 'dikerjakan'
      && (!refId || entry.refId === refId),
  ) || null;
}

export async function fetchActivitySummary(config) {
  if (!backendReady(config)) return null;
  return productionFetch(config, '/activity?summary=1');
}

/** Potong status singkat label karakter agar rapi dan terbaca di HP. */
export function shortActivityLabel(title) {
  let text = String(title || '').replace(/\s+/g, ' ').trim();
  // "Episode 1 · Tes adegan" / "H28-H32 · Produksi" -> bagian prosesnya.
  if (text.includes(' · ')) text = text.split(' · ').slice(1).join(' · ');
  text = text.replace(/\.$/, '');
  return text.length > 32 ? `${text.slice(0, 31).trimEnd()}…` : text;
}

/**
 * Label status realtime per employee: ringkasan backend menang,
 * sisanya diturunkan dari entri dikerjakan terbaru log gabungan
 * (tugas/tahap/bab yang sudah terpolling sebelum Worker baru aktif).
 */
export function activityLabelByEmployee(entries = [], summary = {}) {
  const labels = {};
  for (const entry of entries) {
    if (entry.status !== 'dikerjakan' || labels[entry.employeeId]) continue;
    // Entri yang lebih baru bukan dikerjakan berarti proses selesai.
    const newer = entries.find((item) => item.employeeId === entry.employeeId);
    if (newer && newer !== entry) { labels[entry.employeeId] = ''; continue; }
    labels[entry.employeeId] = shortActivityLabel(entry.title);
  }
  for (const [employeeId, item] of Object.entries(summary || {})) {
    if (item?.title) labels[employeeId] = shortActivityLabel(item.title);
  }
  return Object.fromEntries(Object.entries(labels).filter(([, v]) => v));
}
