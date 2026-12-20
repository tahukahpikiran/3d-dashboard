import { useEffect, useRef, useState } from 'react';
import { Check, Clapperboard, Play, RotateCcw } from 'lucide-react';
import { backendReady } from '../adapters/taskBridge.js';
import { decideBatchVideo, fetchPreviewObjectUrl } from '../adapters/production.js';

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
  return employee ? `${employee.name} · ${employee.role}` : employeeId || '';
}

function VideoPreview({ backendConfig, video }) {
  const [objectUrl, setObjectUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const urlRef = useRef('');

  useEffect(() => () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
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
        <video controls playsInline preload="metadata" src={objectUrl} aria-label={`Preview ${video.code}`} />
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
    if (decision === 'approve' && !confirm(`Setujui video final ${video.code}? Setelah semua video batch ini disetujui, penjadwalan jalan otomatis.`)) return;
    setBusy(true);
    try {
      const data = await decideBatchVideo(backendConfig, batch.id, video.id, decision, note.trim());
      onBatchChange(data.batch);
      showToast(decision === 'approve'
        ? `${video.code} disetujui.`
        : `Revisi ${video.code} terkirim ke Kuro.`);
    } catch {
      showToast('Keputusan belum terkirim. Worker mungkin belum diperbarui, coba lagi setelah login.');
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

export default function ProductionPanel({ batches, loading, message, backendConfig, employees, onBatchChange, showToast }) {
  if (!backendReady(backendConfig)) {
    return (
      <div className="empty-state">
        <strong>Login dulu untuk melihat proses produksi</strong>
        <p>Papan batch, preview video final, dan konfirmasi akhir hanya tampil setelah login di menu Data.</p>
      </div>
    );
  }
  if (loading && !batches.length) return <p className="empty-copy">Memuat papan produksi.</p>;
  if (!batches.length) {
    return (
      <div className="empty-state">
        <strong>Belum ada batch produksi</strong>
        <p>{message || 'Batch pertama akan tampil di sini begitu Kuro menyinkronkannya.'}</p>
      </div>
    );
  }
  return (
    <div className="production-batches">
      {message ? <p className="panel-note">{message}</p> : null}
      {batches.map((batch) => (
        <section className="production-batch" key={batch.id} aria-label={`Batch ${batch.label}`}>
          <header className="production-batch-head">
            <div>
              <h3><Clapperboard aria-hidden="true" /> {batch.label}</h3>
              <p>
                {batch.airStart ? `Tayang ${formatDate(batch.airStart)} sampai ${formatDate(batch.airEnd)}` : ''}
                {batch.updatedAt ? ` · Diperbarui ${formatUpdated(batch.updatedAt)} WIB` : ''}
              </p>
            </div>
            {batch.notify ? <span className="status status-menunggu_konfirmasi">Final siap ditinjau</span> : null}
          </header>
          <ol className="production-stages">
            {(batch.stages || []).map((stage) => (
              <li key={stage.key} className={batch.stage === stage.key ? 'current' : ''}>
                <span className={`status status-${stage.status}`}>{STATUS_LABEL[stage.status] || stage.status}</span>
                <strong>{stage.label}</strong>
                <small>{employeeName(employees, stage.employeeId)}</small>
                {stage.note ? <p>{stage.note}</p> : null}
                {stage.updatedAt ? <small>{formatUpdated(stage.updatedAt)} WIB</small> : null}
              </li>
            ))}
          </ol>
          <ul className="production-videos">
            {(batch.videos || []).map((video) => (
              <VideoRow
                key={video.id}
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
      ))}
    </div>
  );
}
