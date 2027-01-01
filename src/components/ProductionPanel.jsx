import { useEffect, useRef, useState } from 'react';
import Swal from 'sweetalert2';
import { Check, Play, RotateCcw } from 'lucide-react';
import { backendReady } from '../adapters/taskBridge.js';
import { decideBatchVideo, fetchPreviewObjectUrl } from '../adapters/production.js';
import { latestCurrentWork } from '../statusDerivation.js';
import { CurrentWorkLine } from './ActivityLogPanel.jsx';
import { resolveSelectedBatchId, windowBatches } from '../batchSelection.js';
import { duckLofi } from '../lofi.js';

const STATUS_LABEL = {
  menunggu: 'Menunggu',
  dikerjakan: 'Dikerjakan',
  selesai: 'Selesai',
  menunggu_konfirmasi: 'Menunggu konfirmasi',
  revisi: 'Revisi',
  bermasalah: 'Bermasalah',
  terjadwal: 'Terjadwal',
  tayang: 'Tayang',
};

function formatDate(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric',
  }).format(new Date(value));
}

function formatUpdated(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(value)).replace(':', '.');
}

function employeeName(employees, employeeId) {
  if (employeeId === 'user') return 'Kamu';
  const employee = employees.find((item) => item.id === employeeId);
  return employee ? employee.name : employeeId || '';
}

export { STATUS_LABEL, employeeName, formatDate, formatUpdated };

async function confirmDialog(title, text, confirmText = 'Ya, lanjut') {
  const result = await Swal.fire({
    // Modal dashboard memakai <dialog> top layer: SweetAlert harus
    // dirender di dalam dialog terbuka agar tidak tertutup di belakang.
    target: document.querySelector('dialog[open]') || document.body,
    title, text, icon: 'question', showCancelButton: true,
    confirmButtonText: confirmText, cancelButtonText: 'Batal',
    confirmButtonColor: '#0f766e', cancelButtonColor: '#64748b',
    reverseButtons: true, focusCancel: true,
  });
  return result.isConfirmed;
}

function VideoPreview({ backendConfig, video }) {
  const [objectUrl, setObjectUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const urlRef = useRef('');

  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    duckLofi(false);
  }, []);

  if (!video.previewKey) return null;

  async function loadPreview() {
    setLoading(true);
    setError('');
    try {
      const url = await fetchPreviewObjectUrl(backendConfig, video.previewKey);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      setObjectUrl(url);
    } catch {
      setError('Preview belum bisa dimuat. Worker mungkin belum diperbarui.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="production-preview">
      {objectUrl ? (
        <video controls playsInline preload="metadata" src={objectUrl} aria-label={`Preview ${video.code}`} onPlay={() => duckLofi(true)} onPause={() => duckLofi(false)} onEnded={() => duckLofi(false)} />
      ) : (
        <button className="button" type="button" onClick={loadPreview} disabled={loading}>
          <Play aria-hidden="true" /> {loading ? 'Memuat preview' : 'Tonton preview final'}
        </button>
      )}
      {error ? <p className="channel-error">{error}</p> : null}
    </div>
  );
}

function VideoRow({ batch, video, backendConfig, employees, onBatchChange, showToast }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const waiting = video.status === 'menunggu_konfirmasi';

  async function decide(decision) {
    if (decision === 'approve'
      && !(await confirmDialog(
        `Setujui video final ${video.code}${video.part === 2 ? ' Part 2' : ''}?`,
        'Setelah semua video batch ini disetujui, penjadwalan jalan otomatis sesuai pola batch.',
        'Setujui',
      ))) return;
    setBusy(true);
    try {
      const data = await decideBatchVideo(backendConfig, batch.id, video.id, decision, note.trim());
      onBatchChange(data.batch);
      showToast(decision === 'approve'
        ? `${video.code} disetujui.`
        : `Revisi ${video.code} terkirim ke Kuro.`, 'success');
    } catch {
      showToast('Keputusan belum terkirim. Worker mungkin belum diperbarui, coba lagi setelah login.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="production-video">
      <div className="production-video-head">
        <div>
          <strong>{video.code}{video.part === 2 ? ' Part 2' : ''}</strong>
          <span>{video.title || video.topic || 'Judul menyusul dari naskah'}</span>
          <small>
            {video.airDate ? `Tayang ${formatDate(video.airDate)}` : ''}
            {video.approvedAt ? ` · Disetujui ${formatUpdated(video.approvedAt)} WIB` : ''}
          </small>
        </div>
        <span className={`status status-${video.status}`}>{STATUS_LABEL[video.status] || video.status}</span>
      </div>
      {video.revisionNote ? <p className="task-result">Catatan revisi: {video.revisionNote}</p> : null}
      <VideoPreview backendConfig={backendConfig} video={video} />
      {waiting ? (
        <div className="production-decision">
          <label>
            Catatan revisi (bila perlu)
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              placeholder="Contoh: tangan karakter di adegan kedua masih terpotong"
            />
          </label>
          <div className="task-actions">
            <button className="button approve" type="button" disabled={busy} onClick={() => decide('approve')}>
              <Check aria-hidden="true" /> Setujui
            </button>
            <button className="button reject" type="button" disabled={busy} onClick={() => decide('revise')}>
              <RotateCcw aria-hidden="true" /> Minta revisi
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/**
 * Ringkasan batch ringkas di atas modal Tugas: progres 7 tahap tiap batch
 * dan daftar video. Pekerjaan rutin tiap tahap tampil di tab Tugas employee
 * penanggung jawabnya, bukan di menu tersendiri.
 */
export function BatchSummary({ batches, loading, message, employees, loggedIn, pickedBatchId, onPickBatch, activityEntries = [] }) {
  // Nilai ulang tiap menit supaya sub-tab mengikuti pergantian hari/proses
  // walau data batch tidak berubah; polling batch juga memicu render ulang.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  if (!loggedIn) {
    return (
      <p className="panel-note" role="status">
        Login di menu Data untuk melihat ringkasan batch, pekerjaan rutin employee,
        dan konfirmasi video final.
      </p>
    );
  }
  if (loading && !batches.length) return <p className="empty-copy">Memuat ringkasan batch.</p>;
  if (!batches.length) {
    return (
      <p className="panel-note" role="status">
        {message || 'Belum ada batch produksi yang disinkronkan Kuro.'}
      </p>
    );
  }
  // Jendela bergeser dua batch: periode ini + periode berikutnya.
  // Batch lama hilang dari tab begitu periodenya lewat. Di dalam
  // jendela, yang terpilih otomatis mengikuti waktu/proses; pilihan
  // manual user menang selama modal Tugas terbuka dan batchnya masih
  // di dalam jendela (state-nya di TaskBoard, reset saat modal ditutup).
  const windowed = windowBatches(batches, now);
  const currentBatchId = windowed[0]?.id;
  const selectedBatchId = resolveSelectedBatchId(windowed, pickedBatchId, now);
  const shown = windowed.filter((batch) => batch.id === selectedBatchId);
  return (
    <div className="batch-summary">
      {message ? <p className="panel-note">{message}</p> : null}
      {windowed.length > 1 ? (
        <div className="tab-list batch-subtab-list" role="tablist" aria-label="Pilih batch">
          {windowed.map((batch) => (
            <button
              key={batch.id}
              type="button"
              role="tab"
              aria-selected={selectedBatchId === batch.id}
              className={`tab-button queue-tab-button ${selectedBatchId === batch.id ? 'active' : ''}`}
              onClick={() => onPickBatch(batch.id)}
            >
              <span className="queue-tab-label">{batch.label}</span>
              {batch.id === currentBatchId ? <span className="batch-now-label">Sekarang</span> : null}
              {batch.notify ? <span className="queue-count-badge" aria-label="final siap ditinjau">!</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      {shown.map((batch) => (
        <section className="batch-summary-item" key={batch.id} aria-label={`Batch ${batch.label}`}>
          <header className="batch-summary-head">
            <div>
              <h3>{batch.label}</h3>
              <p>
                {batch.airStart ? `Tayang ${formatDate(batch.airStart)} sampai ${formatDate(batch.airEnd)}` : ''}
                {batch.updatedAt ? ` · Diperbarui ${formatUpdated(batch.updatedAt)} WIB` : ''}
              </p>
            </div>
            {batch.notify ? <span className="status status-menunggu_konfirmasi">Final siap ditinjau</span> : null}
          </header>
          <CurrentWorkLine entry={latestCurrentWork(activityEntries, 'batch', batch.id)} employees={employees} />
          <ol className="batch-stepper">
            {(batch.stages || []).map((stage) => (
              <li key={stage.key} className={batch.stage === stage.key ? 'current' : ''}>
                <strong>{stage.label}</strong>
                <small>{employeeName(employees, stage.employeeId)}</small>
                <span className={`status status-${stage.status}`}>{STATUS_LABEL[stage.status] || stage.status}</span>
                {batch.stage === stage.key && stage.note ? <p>{stage.note}</p> : null}
              </li>
            ))}
          </ol>
          <div className="batch-videos">
            <h4>Video batch ini ({(batch.videos || []).length})</h4>
            <ul>
              {(batch.videos || []).map((video) => (
                <li key={video.id}>
                  <div>
                    <strong>{video.code}{video.part === 2 ? ' Part 2' : ''}</strong>
                    <span>{video.title || video.topic || 'Judul menyusul dari naskah'}</span>
                    {video.airDate ? <small>Tayang {formatDate(video.airDate)}</small> : null}
                  </div>
                  <span className={`status status-${video.status}`}>{STATUS_LABEL[video.status] || video.status}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ))}
    </div>
  );
}

/** Video final yang menunggu keputusan user; preview KV dan Setujui/Minta revisi. */
export function ConfirmationQueue({ batches, backendConfig, employees, loggedIn, onBatchChange, showToast }) {
  const waiting = (batches || []).flatMap((batch) =>
    (batch.videos || [])
      .filter((video) => video.status === 'menunggu_konfirmasi')
      .map((video) => ({ batch, video })));
  if (!loggedIn || !backendReady(backendConfig)) {
    return (
      <p className="panel-note" role="status">
        Login di menu Data untuk menonton preview final dan memberi konfirmasi.
      </p>
    );
  }
  if (!waiting.length) {
    return (
      <div className="empty-state">
        <strong>Tidak ada final yang menunggu konfirmasimu.</strong>
        <p>Video final berikutnya muncul di sini setelah produksi dan QC selesai. Kamu menerima notifikasi saat final siap ditinjau.</p>
      </div>
    );
  }
  return (
    <section className="confirmation-queue" aria-label="Menunggu konfirmasimu">
      <h3>Menunggu konfirmasimu</h3>
      <p className="panel-note">
        {waiting.length} final siap ditinjau. Tonton preview finalnya, lalu Setujui atau Minta revisi per video.
        Penjadwalan jalan otomatis setelah semua video batch itu disetujui.
      </p>
      <ul className="production-videos">
        {waiting.map(({ batch, video }) => (
          <VideoRow
            key={`${batch.id}-${video.id}`}
            batch={batch}
            video={video}
            backendConfig={backendConfig}
            employees={employees}
            onBatchChange={onBatchChange}
            showToast={showToast}
          />
        ))}
      </ul>
    </section>
  );
}
