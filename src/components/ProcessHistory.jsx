import { useMemo, useState } from 'react';
import { Clapperboard, ListChecks, Search } from 'lucide-react';
import { STATUS_LABEL, employeeName, formatDate, formatUpdated } from './ProductionPanel.jsx';

function wibDate(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(value));
}

function checksForBatch(batch, schedules) {
  const start = wibDate(batch.airStart);
  const end = wibDate(batch.airEnd);
  return (schedules || [])
    .filter((item) => {
      if (!item.runAt) return false;
      const date = wibDate(item.runAt);
      return (!start || date >= start) && (!end || date <= end);
    })
    .sort((a, b) => String(a.runAt).localeCompare(String(b.runAt)));
}

function batchHasProblem(batch, checks) {
  return (batch.stages || []).some((stage) => ['bermasalah', 'revisi'].includes(stage.status))
    || (batch.videos || []).some((video) => ['bermasalah', 'revisi'].includes(video.status))
    || checks.some((item) => item.status === 'bermasalah');
}

function batchMatches(batch, query) {
  if (!query) return true;
  const haystack = [
    batch.label,
    ...(batch.videos || []).flatMap((video) => [video.code, video.title, video.topic]),
  ].join(' ').toLowerCase();
  return haystack.includes(query);
}

function finalStage(batch) {
  const stages = batch.stages || [];
  return stages.find((stage) => stage.key === 'evaluasi')
    || stages.find((stage) => stage.key === batch.stage)
    || stages.at(-1)
    || null;
}

/**
 * Riwayat proses lengkap untuk evaluasi: semua batch dari backend,
 * tanpa saringan jendela dua periode yang berlaku di tampilan kerja.
 * Data hanya dibaca, tidak ada yang dihapus di sini; preview video
 * tetap dihapus setelah terjadwal, riwayat berisi teks dan status.
 */
export default function ProcessHistory({ batches, schedules, employees, loggedIn, loading, message }) {
  const [query, setQuery] = useState('');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [pickedBatchId, setPickedBatchId] = useState(null);

  const sorted = useMemo(
    () => (batches || []).filter(Boolean).slice()
      .sort((a, b) => String(b.airStart || '').localeCompare(String(a.airStart || ''))),
    [batches],
  );
  const checksByBatch = useMemo(
    () => new Map(sorted.map((batch) => [batch.id, checksForBatch(batch, schedules)])),
    [sorted, schedules],
  );
  const visible = sorted.filter((batch) => batchMatches(batch, query.trim().toLowerCase())
    && (!onlyProblems || batchHasProblem(batch, checksByBatch.get(batch.id) || [])));
  const selected = visible.find((batch) => batch.id === pickedBatchId) || visible[0] || null;
  const selectedChecks = selected ? checksByBatch.get(selected.id) || [] : [];

  if (!loggedIn) {
    return (
      <p className="panel-note" role="status">
        Login di menu Data untuk membuka riwayat batch dan log prosesnya.
        Riwayat metrik manual tetap bisa dibuka di sub-tab sebelah.
      </p>
    );
  }
  if (loading && !sorted.length) return <p className="empty-copy">Memuat riwayat batch.</p>;
  if (!sorted.length) {
    return (
      <p className="panel-note" role="status">
        {message || 'Belum ada batch yang disinkronkan Kuro.'}
      </p>
    );
  }

  return (
    <div className="process-history">
      {message ? <p className="panel-note">{message}</p> : null}
      <div className="history-controls">
        <label className="history-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari kode, judul, atau topik, mis. H23 atau Asch"
            aria-label="Cari riwayat batch"
          />
        </label>
        <label className="history-filter">
          <input
            type="checkbox"
            checked={onlyProblems}
            onChange={(event) => setOnlyProblems(event.target.checked)}
          />
          Hanya yang bermasalah atau revisi
        </label>
      </div>
      {!visible.length ? (
        <p className="empty-copy">Tidak ada batch yang cocok dengan pencarian atau filter itu.</p>
      ) : (
        <div className="history-layout">
          <ul className="history-batch-list" aria-label="Daftar batch">
            {visible.map((batch) => {
              const stage = finalStage(batch);
              const problem = batchHasProblem(batch, checksByBatch.get(batch.id) || []);
              return (
                <li key={batch.id}>
                  <button
                    type="button"
                    className={`history-batch-button ${selected?.id === batch.id ? 'active' : ''}`}
                    aria-pressed={selected?.id === batch.id}
                    onClick={() => setPickedBatchId(batch.id)}
                  >
                    <strong>{batch.label}</strong>
                    <small>
                      {batch.airStart ? `Tayang ${formatDate(batch.airStart)} sampai ${formatDate(batch.airEnd)}` : 'Tanggal tayang belum ada'}
                    </small>
                    <span className="history-batch-meta">
                      {stage ? (
                        <span className={`status status-${stage.status}`}>
                          {stage.label}: {STATUS_LABEL[stage.status] || stage.status}
                        </span>
                      ) : null}
                      {problem ? <span className="status status-bermasalah">Ada masalah/revisi</span> : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {selected ? (
            <section className="history-detail" aria-label={`Riwayat ${selected.label}`}>
              <header className="batch-summary-head">
                <div>
                  <h3>{selected.label}</h3>
                  <p>
                    {selected.airStart ? `Tayang ${formatDate(selected.airStart)} sampai ${formatDate(selected.airEnd)}` : ''}
                    {selected.updatedAt ? ` · Diperbarui ${formatUpdated(selected.updatedAt)} WIB` : ''}
                  </p>
                </div>
                {selected.notify ? <span className="status status-menunggu_konfirmasi">Final siap ditinjau</span> : null}
              </header>

              <h4 className="history-heading">Tahap proses</h4>
              <ol className="batch-stepper history-stepper">
                {(selected.stages || []).map((stage) => (
                  <li key={stage.key} className={selected.stage === stage.key ? 'current' : ''}>
                    <strong>{stage.label}</strong>
                    <small>{employeeName(employees, stage.employeeId)}</small>
                    <span className={`status status-${stage.status}`}>{STATUS_LABEL[stage.status] || stage.status}</span>
                    {stage.note ? <p>{stage.note}</p> : null}
                    {stage.updatedAt ? <small>{formatUpdated(stage.updatedAt)} WIB</small> : null}
                  </li>
                ))}
              </ol>

              <section className="history-group history-group-videos" aria-label="Video batch ini">
              <h4 className="history-group-heading">
                <Clapperboard aria-hidden="true" />
                <span>Video</span>
                <span className="task-group-count" aria-label={`${(selected.videos || []).length} video`}>{(selected.videos || []).length}</span>
              </h4>
              <ul className="history-videos">
                {(selected.videos || []).map((video) => (
                  <li key={video.id}>
                    <div>
                      <strong>{video.code}{video.part === 2 ? ' Part 2' : ''}</strong>
                      <span>{video.title || 'Judul menyusul dari naskah'}</span>
                      {video.topic ? <small>Topik: {video.topic}</small> : null}
                      <small>
                        {video.airDate ? `Tayang ${formatDate(video.airDate)}` : ''}
                        {video.approvedAt ? ` · Disetujui ${formatUpdated(video.approvedAt)} WIB` : ''}
                        {video.updatedAt ? ` · Diperbarui ${formatUpdated(video.updatedAt)} WIB` : ''}
                      </small>
                      {video.revisionNote ? <small>Catatan revisi: {video.revisionNote}</small> : null}
                    </div>
                    <span className={`status status-${video.status}`}>{STATUS_LABEL[video.status] || video.status}</span>
                  </li>
                ))}
              </ul>
              </section>

              <section className="history-group history-group-checks" aria-label="Log cek periode ini">
              <h4 className="history-group-heading">
                <ListChecks aria-hidden="true" />
                <span>Log cek periode ini</span>
                <span className="task-group-count" aria-label={`${selectedChecks.length} log cek`}>{selectedChecks.length}</span>
              </h4>
              {selectedChecks.length ? (
                <ul className="history-checks">
                  {selectedChecks.map((item) => (
                    <li key={item.id}>
                      <div>
                        <strong>{item.title}</strong>
                        <small>{formatUpdated(item.runAt)} WIB · {employeeName(employees, item.employeeId)}</small>
                        {item.result ? <small>{item.result}</small> : null}
                      </div>
                      <span className={`status status-${item.status}`}>{STATUS_LABEL[item.status] || item.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-copy">Belum ada log cek pada rentang tayang batch ini.</p>
              )}
              </section>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
