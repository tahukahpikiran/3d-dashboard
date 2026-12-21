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
