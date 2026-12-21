import { useMemo, useState } from 'react';
import { BadgeCheck, Check, Clapperboard, ListChecks, RotateCcw } from 'lucide-react';
import { backendReady } from '../adapters/taskBridge.js';
import { LONGFORM_GATE_KEYS, decideLongformGate, latestCurrentWork } from '../adapters/production.js';
import { CurrentWorkLine } from './ActivityLogPanel.jsx';
import { STATUS_LABEL, employeeName, formatDate, formatUpdated } from './ProductionPanel.jsx';
import { AttachmentButtons, AttachmentPreviewModal } from './ResultAttachment.jsx';

function stageEmployees(employees, stage) {
  const ids = stage.employeeIds?.length ? stage.employeeIds : [stage.employeeId];
  return ids.map((id) => employeeName(employees, id)).filter(Boolean).join(' + ');
}

function GateDecision({ episode, stage, backendConfig, onEpisodeChange, showToast }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const gateLabel = stage.key === 'persetujuan_gaya' ? 'gaya' : 'final';

  async function decide(decision) {
    if (decision === 'revise' && !note.trim()) {
      showToast('Tulis catatan revisinya dulu supaya jelas yang harus diperbaiki.', 'warn');
      return;
    }
    if (decision === 'approve'
      && !confirm(`Setujui ${gateLabel} episode "${episode.title}"? Tahap berikutnya langsung jalan.`)) return;
    setBusy(true);
    try {
      const data = await decideLongformGate(backendConfig, episode.id, stage.key, decision, note.trim());
      onEpisodeChange(data.episode);
      showToast(decision === 'approve'
        ? `${stage.label} disetujui. Produksi lanjut ke tahap berikutnya.`
        : `Revisi ${stage.label.toLowerCase()} terkirim ke Kuro.`, 'success');
    } catch {
      showToast('Keputusan belum terkirim. Worker mungkin belum diperbarui, coba lagi setelah login.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="production-decision longform-gate-decision">
      <label>
        Catatan revisi (wajib bila minta revisi)
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          placeholder={stage.key === 'persetujuan_gaya'
            ? 'Contoh: gerakan otak di hook masih kaku, perhalus tweening-nya'
            : 'Contoh: SFX di bab Ruminasi terlalu keras'}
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
  );
}

function StageDetail({ episode, stage, employees, backendConfig, readOnly, onEpisodeChange, showToast, onOpenAttachment }) {
  const isGate = LONGFORM_GATE_KEYS.includes(stage.key);
  const waiting = isGate && stage.status === 'menunggu_konfirmasi';
  return (
    <li className={`longform-stage ${episode.stage === stage.key ? 'current' : ''} ${waiting ? 'gate-waiting' : ''}`}>
      <div className="longform-stage-head">
        <div>
          <strong>{stage.label}{isGate ? ' · gerbang keputusanmu' : ''}</strong>
          <small>
            {stageEmployees(employees, stage)}
            {stage.updatedAt ? ` · Diperbarui ${formatUpdated(stage.updatedAt)} WIB` : ''}
            {stage.approvedAt ? ` · Disetujui ${formatUpdated(stage.approvedAt)} WIB` : ''}
          </small>
        </div>
        <span className={`status status-${stage.status}`}>{STATUS_LABEL[stage.status] || stage.status}</span>
      </div>
      {stage.note ? <p className="longform-note">{stage.note}</p> : null}
      {stage.revisionNote ? <p className="task-result">Catatan revisi: {stage.revisionNote}</p> : null}
      <AttachmentButtons
        task={{ title: `${episode.title} · ${stage.label}`, resultAttachments: stage.attachments || [] }}
        label="Lihat lampiran"
        onOpen={(attachment, item) => onOpenAttachment({ attachment, task: item })}
      />
      {(stage.decisions || []).length ? (
        <ul className="longform-decisions" aria-label={`Riwayat keputusan ${stage.label}`}>
          {stage.decisions.map((decision, index) => (
            <li key={`${decision.at}-${index}`}>
              <BadgeCheck aria-hidden="true" />
              <span>
                {decision.decision === 'approve' ? 'Disetujui' : 'Minta revisi'}
                {decision.at ? ` · ${formatUpdated(decision.at)} WIB` : ''}
                {decision.note ? ` · ${decision.note}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {waiting && !readOnly ? (
        <GateDecision
          episode={episode}
          stage={stage}
          backendConfig={backendConfig}
          onEpisodeChange={onEpisodeChange}
          showToast={showToast}
        />
      ) : null}
    </li>
  );
}

/**
 * Papan produksi long-form: daftar semua episode (termasuk yang selesai,
 * log tidak dihapus), stepper 9 tahap, bab, lampiran tiap tahap/bab, dan
 * gerbang persetujuan gaya + konfirmasi final milik user.
 */
export default function LongFormPanel({
  episodes, loading, message, employees, backendConfig, loggedIn,
  onEpisodeChange, showToast, readOnly = false, activityEntries = [],
}) {
  const [pickedEpisodeId, setPickedEpisodeId] = useState(null);
  const [attachmentSelection, setAttachmentSelection] = useState(null);
  const sorted = useMemo(
    () => (episodes || []).filter(Boolean).slice()
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)),
    [episodes],
  );
  const selected = sorted.find((episode) => episode.id === pickedEpisodeId) || sorted[0] || null;

  if (!loggedIn || !backendReady(backendConfig)) {
    return (
      <p className="panel-note" role="status">
        Login di menu Data untuk melihat papan produksi long-form dan memberi keputusan gerbang.
      </p>
    );
  }
  if (loading && !sorted.length) return <p className="empty-copy">Memuat papan long-form.</p>;
  if (!sorted.length) {
    return (
      <p className="panel-note" role="status">
        {message || 'Belum ada episode long-form yang disinkronkan Kuro.'}
      </p>
    );
  }

  return (
    <div className="longform-board">
      {message ? <p className="panel-note">{message}</p> : null}
      {sorted.length > 1 ? (
        <div className="tab-list batch-subtab-list" role="tablist" aria-label="Pilih episode long-form">
          {sorted.map((episode) => {
            const waiting = (episode.stages || []).some(
              (stage) => LONGFORM_GATE_KEYS.includes(stage.key) && stage.status === 'menunggu_konfirmasi',
            );
            return (
              <button
                key={episode.id}
                type="button"
                role="tab"
                aria-selected={selected?.id === episode.id}
                className={`tab-button queue-tab-button ${selected?.id === episode.id ? 'active' : ''}`}
                onClick={() => setPickedEpisodeId(episode.id)}
              >
                <span className="queue-tab-label">{episode.code || episode.title}</span>
                {waiting ? <span className="queue-count-badge" aria-label="menunggu keputusanmu">!</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {selected ? (
        <section className="batch-summary-item longform-episode" aria-label={`Episode ${selected.title}`}>
          <header className="batch-summary-head">
            <div>
              <h3>{selected.code ? `${selected.code} · ` : ''}{selected.title}</h3>
              <p>
                {selected.targetDuration ? `Target ${selected.targetDuration}` : ''}
                {selected.airDate ? ` · Tayang ${formatDate(selected.airDate)}` : ' · Tanggal tayang belum ditentukan'}
                {selected.updatedAt ? ` · Diperbarui ${formatUpdated(selected.updatedAt)} WIB` : ''}
              </p>
            </div>
            {(selected.stages || []).some(
              (stage) => LONGFORM_GATE_KEYS.includes(stage.key) && stage.status === 'menunggu_konfirmasi',
            ) ? <span className="status status-menunggu_konfirmasi">Menunggu keputusanmu</span> : null}
          </header>
          {selected.note ? <p className="longform-episode-note">{selected.note}</p> : null}
          <CurrentWorkLine entry={latestCurrentWork(activityEntries, 'longform', selected.id)} employees={employees} />

          <ol className="batch-stepper longform-stepper">
            {(selected.stages || []).map((stage) => (
              <li key={stage.key} className={selected.stage === stage.key ? 'current' : ''}>
                <strong>{stage.label}</strong>
                <small>{stageEmployees(employees, stage)}</small>
                <span className={`status status-${stage.status}`}>{STATUS_LABEL[stage.status] || stage.status}</span>
              </li>
            ))}
          </ol>

          <section className="history-group history-group-videos longform-group" aria-label="Tahap episode">
            <h4 className="history-group-heading">
              <Clapperboard aria-hidden="true" />
              <span>Tahap episode</span>
              <span className="task-group-count" aria-label={`${(selected.stages || []).length} tahap`}>
                {(selected.stages || []).length}
              </span>
            </h4>
            <ul className="longform-stages">
              {(selected.stages || []).map((stage) => (
                <StageDetail
                  key={stage.key}
                  episode={selected}
                  stage={stage}
                  employees={employees}
                  backendConfig={backendConfig}
                  readOnly={readOnly}
                  onEpisodeChange={onEpisodeChange}
                  showToast={showToast}
                  onOpenAttachment={setAttachmentSelection}
                />
              ))}
            </ul>
          </section>

          <section className="history-group history-group-checks longform-group" aria-label="Bab episode">
            <h4 className="history-group-heading">
              <ListChecks aria-hidden="true" />
              <span>Bab episode</span>
              <span className="task-group-count" aria-label={`${(selected.chapters || []).length} bab`}>
                {(selected.chapters || []).length}
              </span>
            </h4>
            {(selected.chapters || []).length ? (
              <ul className="longform-chapters">
                {selected.chapters.map((chapter) => (
                  <li key={chapter.id}>
                    <div className="longform-chapter-head">
                      <div>
                        <strong>{chapter.title}</strong>
                        <small>
                          {chapter.timeRange || ''}
                          {chapter.keyword ? ` · Kata kunci: ${chapter.keyword}` : ''}
                        </small>
                        {chapter.note ? <small>{chapter.note}</small> : null}
                      </div>
                      <span className={`status status-${chapter.status}`}>
                        {STATUS_LABEL[chapter.status] || chapter.status}
                      </span>
                    </div>
                    <AttachmentButtons
                      task={{ title: `${selected.title} · ${chapter.title}`, resultAttachments: chapter.attachments || [] }}
                      label="Lihat lampiran"
                      onOpen={(attachment, item) => setAttachmentSelection({ attachment, task: item })}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-copy">Bab episode belum disinkronkan.</p>
            )}
          </section>
        </section>
      ) : null}
      <AttachmentPreviewModal
        selection={attachmentSelection}
        backendConfig={backendConfig}
        onClose={() => setAttachmentSelection(null)}
      />
    </div>
  );
}
