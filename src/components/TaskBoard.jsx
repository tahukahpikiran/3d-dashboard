import { useEffect, useState } from 'react';
import { Activity, BadgeCheck, Clapperboard, Layers, ListTodo, Trash2 } from 'lucide-react';
import { PRIORITY, STATUS } from '../constants.js';
import { isGateManagedTask, pendingConfirmationCount, pendingGateForTask, pendingLongformGateCount } from '../adapters/production.js';
import ActivityLogPanel from './ActivityLogPanel.jsx';
import { BatchSummary, ConfirmationQueue } from './ProductionPanel.jsx';
import { windowBatches } from '../batchSelection.js';
import { AttachmentButtons, AttachmentPreviewModal } from './ResultAttachment.jsx';
import LongFormPanel from './LongFormPanel.jsx';
import { currentWorkCount } from '../statusDerivation.js';

const ORDER = ['persetujuan', 'dikerjakan', 'menunggu', 'gagal', 'selesai'];

export default function TaskBoard({ tasks, employees, batches, batchesLoading, batchesMessage, longformEpisodes, longformMessage, activityEntries = [], activityBackendActive = false, onLoadActivity, backendConfig, loggedIn, onBatchChange, onLongformEpisodeChange, showToast, onStatusChange, onApprove, onReject, onDelete }) {
  const employeeById = (id) => employees.find((employee) => employee.id === id) ?? employees[0];
  const pendingCount = pendingConfirmationCount(batches);
  const longformGateCount = pendingLongformGateCount(longformEpisodes);
  // Tugas terhubung episode keputusannya di gerbang Long-form, jadi
  // tidak dihitung sebagai persetujuan kedua di Papan tugas.
  const decisionCount = tasks.filter(
    (task) => task.status === 'persetujuan' && !isGateManagedTask(task, longformEpisodes),
  ).length;
  // Default: Konfirmasi bila ada final menunggu, selain itu Batch.
  // Begitu user memilih tab sendiri, pilihannya dipertahankan.
  const [pickedTab, setPickedTab] = useState(null);
  // Produksi per bab long-form sedang berjalan (tahap/bab dikerjakan
  // atau adegan menunggu keputusan/generate).
  const longformProducing = (longformEpisodes || []).some((episode) =>
    (episode.stages || []).some((stage) => stage.key === 'produksi_bab' && ['dikerjakan', 'revisi'].includes(stage.status))
    || (episode.chapters || []).some((chapter) => ['dikerjakan', 'revisi'].includes(chapter.status)));
  const tab = pickedTab ?? (pendingCount > 0 ? 'konfirmasi'
    : (longformGateCount > 0 || longformProducing) ? 'longform' : 'batch');
  // Pilihan manual sub-tab batch: bertahan selama modal Tugas terbuka
  // (termasuk pindah tab), reset otomatis saat modal ditutup karena
  // komponen ini unmount. Sub-tab hanya menampilkan jendela dua batch
  // (periode ini + berikutnya); bila jendela bergeser dan pilihan
  // manual keluar jendela, pilihan itu gugur ke otomatis.
  const [pickedBatchId, setPickedBatchId] = useState(null);
  const [attachmentSelection, setAttachmentSelection] = useState(null);
  useEffect(() => {
    if (pickedBatchId && batches.length
      && !windowBatches(batches).some((batch) => batch.id === pickedBatchId)) {
      setPickedBatchId(null);
    }
  }, [batches, pickedBatchId]);

  const mergedActivity = activityEntries;
  const openWorkCount = currentWorkCount(mergedActivity);
  // Ambil log backend hanya selama tab Log proses terbuka dan tab
  // browser aktif; refresh mengikuti polling rutin 30 detik.
  useEffect(() => {
    if (tab !== 'log' || !onLoadActivity) return undefined;
    onLoadActivity('');
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') onLoadActivity('');
    }, 30000);
    return () => clearInterval(timer);
  }, [tab, onLoadActivity]);

  const tabs = [
    { id: 'batch', label: 'Batch', Icon: Layers, badge: 0, badgeLabel: '' },
    { id: 'konfirmasi', label: 'Konfirmasi', Icon: BadgeCheck, badge: pendingCount, badgeLabel: `${pendingCount} final siap ditinjau` },
    { id: 'longform', label: 'Long-form', Icon: Clapperboard, badge: longformGateCount, badgeLabel: `${longformGateCount} gerbang perlu keputusan` },
    { id: 'log', label: 'Log proses', Icon: Activity, badge: openWorkCount, badgeLabel: `${openWorkCount} pekerjaan berjalan` },
    { id: 'papan', label: 'Papan tugas', Icon: ListTodo, badge: decisionCount, badgeLabel: `${decisionCount} perlu keputusan` },
  ];

  return (
    <div className="tabs task-tabs">
      <div className="tab-list task-tab-list" role="tablist" aria-label="Tugas">
        {tabs.map(({ id, label, Icon, badge, badgeLabel }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={`tab-button queue-tab-button ${tab === id ? 'active' : ''}`}
            onClick={() => setPickedTab(id)}
          >
            <Icon aria-hidden="true" />
            <span className="queue-tab-label">{label}</span>
            {badge > 0 ? <span className="queue-count-badge" aria-label={badgeLabel}>{badge}</span> : null}
          </button>
        ))}
      </div>

      {tab === 'batch' ? (
        <div className="tab-panel" role="tabpanel">
          <BatchSummary
            batches={batches}
            loading={batchesLoading}
            message={batchesMessage}
            employees={employees}
            loggedIn={loggedIn}
            pickedBatchId={pickedBatchId}
            onPickBatch={setPickedBatchId}
            activityEntries={mergedActivity}
          />
        </div>
      ) : null}

      {tab === 'konfirmasi' ? (
        <div className="tab-panel" role="tabpanel">
          <ConfirmationQueue
            batches={batches}
            backendConfig={backendConfig}
            employees={employees}
            loggedIn={loggedIn}
            onBatchChange={onBatchChange}
            showToast={showToast}
          />
        </div>
      ) : null}

      {tab === 'longform' ? (
        <div className="tab-panel" role="tabpanel">
          <LongFormPanel
            episodes={longformEpisodes}
            loading={batchesLoading}
            message={longformMessage}
            employees={employees}
            backendConfig={backendConfig}
            loggedIn={loggedIn}
            onEpisodeChange={onLongformEpisodeChange}
            showToast={showToast}
            activityEntries={mergedActivity}
          />
        </div>
      ) : null}

      {tab === 'log' ? (
        <div className="tab-panel" role="tabpanel">
          <ActivityLogPanel
            entries={mergedActivity}
            employees={employees}
            loggedIn={loggedIn}
            loading={batchesLoading}
            backendActive={activityBackendActive}
            backendConfig={backendConfig}
          />
        </div>
      ) : null}

      {tab === 'papan' ? (
        <div className="tab-panel task-board" role="tabpanel">
          {!tasks.length ? (
            <div className="empty-state">
              <strong>Antrean tugas manual masih kosong.</strong>
              <p>Tutup panel ini, klik employee di kantor, lalu kirim tugas pertamamu. Pekerjaan rutin tiap employee ada di tab Tugas panelnya masing-masing.</p>
            </div>
          ) : ORDER.map((status) => {
            const group = tasks
              .map((task) => (isGateManagedTask(task, longformEpisodes) && task.status === 'persetujuan'
                ? { ...task, status: 'dikerjakan' }
                : task))
              .filter((task) => task.status === status)
              .slice()
              .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
            if (!group.length) return null;
            return (
              <section className="task-group" key={status} aria-label={STATUS[status]}>
                <h3 className="task-group-heading">{STATUS[status]} <span className="queue-count-badge">{group.length}</span></h3>
                <div className="task-list">
                  {group.map((task) => {
                    const employee = employeeById(task.employeeId);
                    // Tugas backend hanya bisa diputuskan (Setujui/Tolak);
                    // ubah status dan hapus tidak punya jalur backend,
                    // jadi kontrolnya tidak ditampilkan agar tidak mati.
                    const backendTask = task.source === 'kuro' || task.source === 'remote';
                    const gateManaged = isGateManagedTask(task, longformEpisodes);
                    const pendingGate = gateManaged ? pendingGateForTask(task, longformEpisodes) : null;
                    return (
                      <article className="task" key={task.id}>
                        <div className="task-main">
                          <h3>{task.title}</h3>
                          <div className="task-meta">
                            <span className="employee-tag" style={{ '--employee': employee.color }}>{employee.name} · {employee.role}</span>
                            <span>Prioritas {PRIORITY[task.priority] ?? task.priority}</span>
                            {backendTask ? <span>Backend</span> : <span>Lokal</span>}
                            {gateManaged
                              ? <span className="status status-persetujuan">{pendingGate ? `Keputusan di gerbang ${pendingGate.gate.label}` : 'Keputusan di gerbang Long-form'}</span>
                              : (task.sensitive || task.status === 'persetujuan') ? <span className="status status-persetujuan">Butuh persetujuan</span> : null}
                            {task.issueUrl ? <a href={task.issueUrl} target="_blank" rel="noreferrer">Issue</a> : null}
                            <time>{new Date(task.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</time>
                          </div>
                          {task.instruction ? <p>{task.instruction}</p> : null}
                          {task.result ? <div className="task-result"><strong>Catatan:</strong> {task.result}</div> : null}
                          <AttachmentButtons task={task} onOpen={(attachment, item) => setAttachmentSelection({ attachment, task: item })} />
                        </div>
                        <div className="task-actions">
                          {!backendTask ? (
                            <select aria-label={`Ubah status ${task.title}`} value={task.status} onChange={(e) => onStatusChange(task.id, e.target.value)}>
                              {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                            </select>
                          ) : null}
                          {gateManaged ? (
                            <button type="button" className="button approve" onClick={() => setPickedTab('longform')}>
                              {pendingGate ? `Buka gerbang ${pendingGate.gate.label}` : 'Buka tab Long-form'}
                            </button>
                          ) : task.status === 'persetujuan' ? (
                            <>
                              <button type="button" className="button approve" onClick={() => onApprove(task)}>Setujui</button>
                              <button type="button" className="button reject" onClick={() => onReject(task)}>Tolak</button>
                            </>
                          ) : null}
                          {!backendTask ? <button type="button" className="icon-button" aria-label={`Hapus tugas ${task.title}`} onClick={() => onDelete(task.id)}><Trash2 aria-hidden="true" /></button> : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : null}
      <AttachmentPreviewModal
        selection={attachmentSelection}
        backendConfig={backendConfig}
        onClose={() => setAttachmentSelection(null)}
      />
    </div>
  );
}
