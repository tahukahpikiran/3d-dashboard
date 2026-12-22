import { useEffect, useRef, useState } from 'react';
import { PRIORITY, STATUS } from '../constants.js';
import { Activity, ArrowRight, Check, ClipboardList, ListTodo, LoaderCircle, PackageCheck, Repeat, Send, UserCheck, UserRound, Workflow } from 'lucide-react';
import { STATUS_LABEL, formatUpdated } from './ProductionPanel.jsx';
import { AttachmentButtons, AttachmentPreviewModal } from './ResultAttachment.jsx';
import { ActivityEntryList, CurrentWorkLine } from './ActivityLogPanel.jsx';
import { deriveCurrentWork, employeeActivityEntries } from '../statusDerivation.js';

const ROUTINE_ORDER = { bermasalah: 0, revisi: 0, dikerjakan: 1, menunggu_konfirmasi: 2, menunggu: 3, terjadwal: 4, tayang: 5, selesai: 6 };

function routineStatusClass(status) {
  return status === 'bermasalah' ? 'gagal' : status;
}

function RoutineWork({ employee, routine }) {
  const { schedules, stages, longformStages = [], loggedIn, loading, message } = routine;
  if (!loggedIn) {
    return (
      <p className="panel-note" role="status">
        Login di menu Data untuk melihat pekerjaan rutin {employee.name},
        seperti jadwal cek dan tahap batch yang menjadi tanggung jawabnya.
      </p>
    );
  }
  if (loading && !schedules.length && !stages.length && !longformStages.length) {
    return <p className="empty-copy">Memuat pekerjaan rutin {employee.name}.</p>;
  }
  const items = [
    ...schedules.map((item) => ({
      key: `schedule-${item.id}`,
      kind: 'Jadwal kerja',
      title: item.title,
      meta: `${formatUpdated(item.runAt)} WIB`,
      note: item.result || '',
      status: item.status,
      sortTime: new Date(item.runAt).getTime() || 0,
    })),
    ...stages.map((item) => ({
      key: `stage-${item.batchId}-${item.key}`,
      kind: 'Tahap batch',
      title: `${item.label} · ${item.batchLabel}`,
      meta: item.updatedAt ? `Diperbarui ${formatUpdated(item.updatedAt)} WIB` : '',
      note: item.note || '',
      status: item.status,
      sortTime: new Date(item.updatedAt || 0).getTime() || 0,
    })),
    ...longformStages.map((item) => ({
      key: `longform-${item.episodeId}-${item.key}`,
      kind: 'Tahap long-form',
      title: `${item.label} · ${item.episodeTitle}`,
      meta: item.updatedAt ? `Diperbarui ${formatUpdated(item.updatedAt)} WIB` : '',
      note: item.revisionNote || item.note || '',
      status: item.status,
      sortTime: new Date(item.updatedAt || 0).getTime() || 0,
    })),
  ].sort((a, b) =>
    (ROUTINE_ORDER[a.status] ?? 9) - (ROUTINE_ORDER[b.status] ?? 9) || a.sortTime - b.sortTime);

  return (
    <>
      {message ? <p className="panel-note" role="status">{message}</p> : null}
      {items.length ? (
        <ul className="employee-tasks routine-tasks">
          {items.map((item) => (
            <li key={item.key}>
              <div>
                <strong>{item.title}</strong>
                <small>{item.kind}{item.meta ? ` · ${item.meta}` : ''}</small>
                {item.note ? <small>{item.note}</small> : null}
              </div>
              <span className={`status status-${routineStatusClass(item.status)}`}>
                {STATUS_LABEL[item.status] || STATUS[item.status] || item.status}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-copy">
          Belum ada pekerjaan rutin terjadwal untuk {employee.name}.
          Tahap batch, tahap long-form, dan jadwal cek akan tampil di sini begitu Kuro menyinkronkannya.
        </p>
      )}
    </>
  );
}

const PRODUCTION_FLOW = ['Rara', 'Nino', 'Qila', 'Kamu', 'Saka', 'Mona', 'Arka'];

function RoleGuide({ employee }) {
  return (
    <div className="role-guide">
      <p className="role-summary">{employee.summary}</p>

      <section className="role-group" aria-label="Tanggung jawab">
        <h3 className="role-group-heading"><ClipboardList aria-hidden="true" />Tanggung jawab</h3>
        <ul className="role-list">
          {employee.responsibilities.map((item) => (
            <li key={item}><Check aria-hidden="true" /><span>{item}</span></li>
          ))}
        </ul>
      </section>

      <section className="role-group role-group-output" aria-label="Hasil">
        <h3 className="role-group-heading"><PackageCheck aria-hidden="true" />Hasil</h3>
        <p>{employee.output}</p>
      </section>

      <section className="role-group" aria-label="Beri tugas saat">
        <h3 className="role-group-heading"><Send aria-hidden="true" />Beri tugas ke {employee.name} saat</h3>
        <p>{employee.assignWhen}</p>
      </section>

      <section className="role-group" aria-label="Serah terima">
        <h3 className="role-group-heading"><ArrowRight aria-hidden="true" />Serah terima</h3>
        <p>{employee.handoff}</p>
      </section>

      <section className="role-flow" aria-label="Alur produksi">
        <h3 className="role-group-heading"><Workflow aria-hidden="true" />Alur produksi</h3>
        <ol className="role-flow-steps">
          {PRODUCTION_FLOW.map((step) => (
            <li key={step} className={step === employee.name ? 'current' : step === 'Kamu' ? 'owner' : ''}>
              {step === 'Kamu' ? <UserCheck aria-hidden="true" /> : null}
              <span>{step}</span>
            </li>
          ))}
        </ol>
        <p>
          Tahap <strong>Konfirmasi</strong> milikmu: video final yang lolos QC kamu tonton,
          lalu Setujui atau Minta revisi. Tidak ada yang dijadwalkan sebelum kamu setujui.
        </p>
        <p>
          Kuro mengorkestrasi di belakang layar dan membagi eksekusi ke pekerja yang sesuai.
          Kamu cukup memberi perintah ke pekerja terkait
          {employee.id === 'long-form' ? ', dan untuk episode panjang utuh cukup ke Laras.' : '.'}
        </p>
      </section>
    </div>
  );
}

export default function EmployeePanel({ employee, status, currentWork, currentWorkCount, tasks, routine, backendConfig, employees = [], activityEntries = [], activityBackendActive = false, onLoadActivity, onCreateTask }) {
  const [title, setTitle] = useState('');
  const [instruction, setInstruction] = useState('');
  const [priority, setPriority] = useState('normal');
  const [tab, setTab] = useState('task');
  const [sending, setSending] = useState(false);
  const [attachmentSelection, setAttachmentSelection] = useState(null);
  const sendingRef = useRef(false);
  const titleRef = useRef(null);

  useEffect(() => { setTitle(''); setInstruction(''); setPriority('normal'); setTab('task'); }, [employee.id]);
  // Log backend pekerja ini hanya diambil selama tab Log terbuka dan
  // tab browser aktif; refresh 30 detik mengikuti polling rutin.
  useEffect(() => {
    if (tab !== 'log' || !onLoadActivity) return undefined;
    onLoadActivity(employee.id);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') onLoadActivity(employee.id);
    }, 30000);
    return () => clearInterval(timer);
  }, [tab, employee.id, onLoadActivity]);

  async function submit(event) {
    event.preventDefault();
    if (!title.trim() || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      const sent = await onCreateTask({ title: title.trim(), instruction: instruction.trim(), priority });
      if (sent) {
        setTitle(''); setInstruction(''); setPriority('normal');
      }
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const employeeLog = employeeActivityEntries(activityEntries, employee.id);
  // Baris sedang dikerjakan + badge Log dari derivasi bersama App:
  // entri dikerjakan yang sudah ditutup selesai tidak tampil lagi.
  const openWork = deriveCurrentWork(employeeLog, { employeeId: employee.id });
  const currentEntry = currentWork !== undefined ? currentWork : (openWork[0] || null);
  const openWorkCount = currentWorkCount !== undefined ? currentWorkCount : openWork.length;
  const routineCount = routine.loggedIn ? routine.schedules.length + routine.stages.length + (routine.longformStages?.length || 0) : 0;
  const totalCount = tasks.length + routineCount;

  return (
    <div className="employee-panel">
      <div className="employee-hero" style={{ '--employee': employee.color, '--accent': employee.accent }}>
        <div className="avatar" aria-hidden="true" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}avatars.svg)`, backgroundPosition: employee.avatarPosition }} />
        <div>
          <p>{totalCount} tugas tercatat{routineCount ? `, ${routineCount} pekerjaan rutin` : ''}</p>
          <span className={`status status-${status}`}>{status === 'siap' ? 'Siap menerima tugas' : STATUS[status]}</span>
        </div>
      </div>
      <CurrentWorkLine entry={currentEntry} employees={employees} />

      <div className="tabs">
        <div className="tab-list" role="tablist" aria-label={`Menu ${employee.name}`}>
          <button type="button" role="tab" aria-selected={tab === 'task'} className={`tab-button ${tab === 'task' ? 'active' : ''}`} onClick={() => setTab('task')}><Send aria-hidden="true" />Beri tugas</button>
          <button type="button" role="tab" aria-selected={tab === 'role'} className={`tab-button ${tab === 'role' ? 'active' : ''}`} onClick={() => setTab('role')}><ClipboardList aria-hidden="true" />Tanggung jawab</button>
          <button type="button" role="tab" aria-selected={tab === 'tasks'} className={`tab-button ${tab === 'tasks' ? 'active' : ''}`} onClick={() => setTab('tasks')}><ListTodo aria-hidden="true" />Tugas ({totalCount})</button>
          <button type="button" role="tab" aria-selected={tab === 'log'} className={`tab-button ${tab === 'log' ? 'active' : ''}`} onClick={() => setTab('log')}><Activity aria-hidden="true" />Log{openWorkCount ? <span className="queue-count-badge" aria-label={`${openWorkCount} pekerjaan berjalan`}>{openWorkCount}</span> : null}</button>
        </div>
      {tab === 'task' ? <div className="tab-panel" role="tabpanel">
          <div className="templates">
            {employee.templates.map((template) => (
              <button type="button" key={template} disabled={sending} onClick={() => { setTitle(template); titleRef.current?.focus(); }}>
                {template}
              </button>
            ))}
          </div>
          <form className="task-form" onSubmit={submit} aria-busy={sending}>
            <label>Judul tugas
              <input ref={titleRef} disabled={sending} required maxLength="120" placeholder="Apa yang harus dikerjakan?" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>Instruksi
              <textarea disabled={sending} rows="4" placeholder="Konteks, batasan, dan hasil yang kamu harapkan." value={instruction} onChange={(e) => setInstruction(e.target.value)} />
            </label>
            <label>Prioritas
              <select disabled={sending} value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="rendah">Rendah</option>
                <option value="normal">Normal</option>
                <option value="tinggi">Tinggi</option>
              </select>
            </label>
            <button className="button primary wide" type="submit" disabled={sending} aria-busy={sending}>{sending ? <><LoaderCircle className="send-spinner" aria-hidden="true" />Mengirim…</> : <><Send aria-hidden="true" />Kirim ke {employee.name}</>}</button>
          </form>
      </div> : null}
      {tab === 'role' ? <div className="tab-panel" role="tabpanel">
          <RoleGuide employee={employee} />
      </div> : null}
      {tab === 'tasks' ? <div className="tab-panel task-groups" role="tabpanel">
          <section className="task-group task-group-routine" aria-label="Pekerjaan rutin">
            <h3 className="task-group-heading">
              <Repeat aria-hidden="true" />
              <span>Pekerjaan rutin</span>
              <span className="task-group-count" aria-label={`${routineCount} pekerjaan rutin`}>{routineCount}</span>
            </h3>
            <RoutineWork employee={employee} routine={routine} />
          </section>
          <section className="task-group task-group-user" aria-label="Tugas dari kamu">
            <h3 className="task-group-heading">
              <UserRound aria-hidden="true" />
              <span>Tugas dari kamu</span>
              <span className="task-group-count" aria-label={`${tasks.length} tugas dari kamu`}>{tasks.length}</span>
            </h3>
            {tasks.length ? (
              <ul className="employee-tasks">
                {tasks.slice().reverse().map((task) => (
                  <li key={task.id}>
                    <div>
                      <strong>{task.title}</strong>
                      <small>Prioritas {PRIORITY[task.priority] ?? task.priority}</small>
                      {task.result ? <small>{task.result}</small> : null}
                      <AttachmentButtons task={task} onOpen={(attachment, item) => setAttachmentSelection({ attachment, task: item })} />
                    </div>
                    <span className={`status status-${task.status}`}>{STATUS[task.status] || STATUS_LABEL[task.status] || task.status}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="empty-copy">Belum ada tugas manual untuk {employee.name}.</p>}
          </section>
      </div> : null}
      {tab === 'log' ? <div className="tab-panel" role="tabpanel">
          {!routine.loggedIn ? (
            <p className="panel-note" role="status">Login di menu Data untuk melihat log proses {employee.name}.</p>
          ) : (
            <>
              {!activityBackendActive ? (
                <p className="panel-note">
                  Log {employee.name} disusun dari status tugas, tahap produksi, dan jadwal yang sudah ada.
                  Entri rinci per langkah aktif setelah Worker backend diperbarui.
                </p>
              ) : null}
              <ActivityEntryList
                entries={employeeLog.slice(0, 200)}
                employees={employees}
                backendConfig={backendConfig}
                emptyTitle={`Belum ada log proses untuk ${employee.name}.`}
                emptyCopy="Entri muncul saat pekerja ini mulai dan selesai mengerjakan tugas, tahap produksi, atau jadwal cek. Klik entri untuk melihat detailnya."
              />
            </>
          )}
      </div> : null}
      </div>
      <AttachmentPreviewModal
        selection={attachmentSelection}
        backendConfig={backendConfig}
        onClose={() => setAttachmentSelection(null)}
      />
    </div>
  );
}
