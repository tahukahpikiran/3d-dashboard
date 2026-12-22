import { useMemo, useState } from 'react';
import { Activity, ChevronDown, LoaderCircle } from 'lucide-react';
import { STATUS_LABEL, employeeName, formatUpdated } from './ProductionPanel.jsx';
import { AttachmentButtons, AttachmentPreviewModal } from './ResultAttachment.jsx';
import { deriveCurrentWork } from '../statusDerivation.js';

const FILTERS = [
  { id: 'semua', label: 'Semua' },
  { id: 'longform', label: 'Long-form' },
  { id: 'batch', label: 'Batch' },
  { id: 'task', label: 'Tugas' },
  { id: 'schedule', label: 'Jadwal' },
];

export const SCOPE_LABEL = {
  longform: 'Long-form',
  batch: 'Batch',
  task: 'Tugas',
  schedule: 'Jadwal',
  system: 'Sistem',
};

const ACTIVITY_STATUS_LABEL = {
  ...STATUS_LABEL,
  info: 'Info',
};

/**
 * Nama pelaku entri log. Entri scope system selalu tampil sebagai
 * Sistem, termasuk data lama yang salah atribusi ke employee konten.
 */
export function activityActorName(employees, entry) {
  if (entry?.scope === 'system') return 'Sistem';
  return employeeName(employees, entry?.employeeId) || '';
}

/** Baris ringkas pekerjaan yang sedang berjalan. */
export function CurrentWorkLine({ entry, employees }) {
  if (!entry) return null;
  return (
    <p className="current-work-line" role="status">
      <LoaderCircle aria-hidden="true" />
      <span>
        <strong>Sedang dikerjakan:</strong>{' '}
        {activityActorName(employees, entry) ? `${activityActorName(employees, entry)} · ` : ''}
        {entry.title}
        {entry.detail ? ` — ${entry.detail}` : ''}
        {entry.at ? ` (${formatUpdated(entry.at)} WIB)` : ''}
      </span>
    </p>
  );
}

function ActivityEntry({ entry, employees, backendConfig }) {
  const [open, setOpen] = useState(false);
  const [attachmentSelection, setAttachmentSelection] = useState(null);
  const detailId = `activity-detail-${entry.id}`;
  return (
    <li className={`activity-entry activity-entry-${entry.status}`}>
      <button
        type="button"
        className="activity-entry-toggle"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="activity-entry-head">
          <span className="activity-entry-main">
            <strong>{entry.title}</strong>
            <small>
              {formatUpdated(entry.at)} WIB
              {activityActorName(employees, entry)
                ? ` · ${activityActorName(employees, entry)}` : ''}
              {` · ${SCOPE_LABEL[entry.scope] || entry.scope}`}
            </small>
          </span>
          <span className={`status status-${entry.status}`}>
            {ACTIVITY_STATUS_LABEL[entry.status] || entry.status}
          </span>
          <ChevronDown aria-hidden="true" className={`activity-chevron ${open ? 'open' : ''}`} />
        </span>
      </button>
      {open ? (
        <div className="activity-entry-detail" id={detailId}>
          <dl>
            <div><dt>Waktu</dt><dd>{formatUpdated(entry.at)} WIB</dd></div>
            <div><dt>Pekerja</dt><dd>{activityActorName(employees, entry) || entry.employeeId || 'Kuro'}</dd></div>
            <div><dt>Scope</dt><dd>{SCOPE_LABEL[entry.scope] || entry.scope}</dd></div>
            {entry.refId ? <div><dt>Referensi</dt><dd>{entry.refId}</dd></div> : null}
            <div>
              <dt>Status</dt>
              <dd>{ACTIVITY_STATUS_LABEL[entry.status] || entry.status}</dd>
            </div>
          </dl>
          {entry.detail ? <p>{entry.detail}</p> : <p>Tidak ada detail tambahan untuk entri ini.</p>}
          {(entry.attachments || []).length ? (
            <AttachmentButtons
              task={{ title: entry.title, resultAttachments: entry.attachments }}
              label="Lihat lampiran terkait"
              onOpen={(attachment, item) => setAttachmentSelection({ attachment, task: item })}
            />
          ) : null}
        </div>
      ) : null}
      <AttachmentPreviewModal
        selection={attachmentSelection}
        backendConfig={backendConfig}
        onClose={() => setAttachmentSelection(null)}
      />
    </li>
  );
}

/** Daftar entri log, terbaru dulu, tiap entri bisa dibuka detailnya. */
export function ActivityEntryList({ entries, employees, backendConfig, emptyTitle, emptyCopy }) {
  const [shownCount, setShownCount] = useState(50);
  if (!entries.length) {
    return (
      <div className="empty-state">
        <strong>{emptyTitle}</strong>
        <p>{emptyCopy}</p>
      </div>
    );
  }
  return (
    <>
      <ol className="activity-entries">
        {entries.slice(0, shownCount).map((entry) => (
          <ActivityEntry
            key={entry.id}
            entry={entry}
            employees={employees}
            backendConfig={backendConfig}
          />
        ))}
      </ol>
      {entries.length > shownCount ? (
        <button
          type="button"
          className="button activity-load-more"
          onClick={() => setShownCount((count) => count + 50)}
        >
          Muat 50 lagi
        </button>
      ) : null}
    </>
  );
}

/**
 * Log proses live global: gabungan semua pekerja dengan filter scope.
 * Entri backend /activity digabung log turunan data yang sudah ada.
 * Terbaru dulu, waktu WIB, hanya setelah login.
 */
export default function ActivityLogPanel({
  entries, employees, loggedIn, loading, backendActive, backendConfig,
}) {
  const [filter, setFilter] = useState('semua');
  const shown = useMemo(
    () => (entries || [])
      .filter((entry) => filter === 'semua' || entry.scope === filter)
      .slice(0, 200),
    [entries, filter],
  );
  // Hanya pekerjaan yang belum ditutup entri terminal lebih baru,
  // didedupe per pekerjaan unik (derivasi bersama).
  const current = useMemo(
    () => deriveCurrentWork(entries || []).slice(0, 5),
    [entries],
  );

  if (!loggedIn) {
    return (
      <p className="panel-note" role="status">
        Login di menu Data untuk melihat log proses yang sedang dikerjakan.
      </p>
    );
  }
  if (loading && !(entries || []).length) {
    return <p className="empty-copy">Memuat log proses.</p>;
  }

  return (
    <div className="activity-log">
      {current.length ? (
        <section className="activity-current" aria-label="Sedang dikerjakan sekarang">
          <h3><Activity aria-hidden="true" /> Sedang dikerjakan sekarang</h3>
          <ul>
            {current.map((entry) => (
              <li key={entry.id}>
                <strong>{activityActorName(employees, entry) || 'Kuro'}</strong>
                <span>{entry.title}{entry.detail ? ` — ${entry.detail}` : ''}</span>
                <time>{formatUpdated(entry.at)} WIB</time>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="panel-note" role="status">
          Tidak ada proses yang sedang dikerjakan saat ini. Riwayat proses terbaru ada di bawah.
        </p>
      )}

      <div className="tab-list activity-filter-list" role="tablist" aria-label="Filter log proses">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={`tab-button queue-tab-button ${filter === item.id ? 'active' : ''}`}
            onClick={() => setFilter(item.id)}
          >
            <span className="queue-tab-label">{item.label}</span>
          </button>
        ))}
      </div>

      {!backendActive ? (
        <p className="panel-note">
          Log ini disusun dari status tugas, tahap produksi, dan jadwal yang sudah ada.
          Entri log rinci per langkah aktif setelah Worker backend diperbarui.
        </p>
      ) : null}

      <ActivityEntryList
        entries={shown}
        employees={employees}
        backendConfig={backendConfig}
        emptyTitle="Belum ada entri log untuk filter ini."
        emptyCopy="Entri muncul saat tugas, tahap produksi, atau jadwal cek mulai dan selesai dikerjakan. Klik entri untuk melihat detailnya."
      />
    </div>
  );
}
