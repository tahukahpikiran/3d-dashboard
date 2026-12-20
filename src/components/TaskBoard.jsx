import { Trash2 } from 'lucide-react';
import { PRIORITY, STATUS } from '../constants.js';
import { BatchSummary, ConfirmationQueue } from './ProductionPanel.jsx';

const ORDER = ['persetujuan', 'dikerjakan', 'menunggu', 'gagal', 'selesai'];

export default function TaskBoard({ tasks, employees, batches, batchesLoading, batchesMessage, backendConfig, loggedIn, onBatchChange, showToast, onStatusChange, onApprove, onReject, onDelete }) {
  const employeeById = (id) => employees.find((employee) => employee.id === id) ?? employees[0];
  return (
    <div className="task-board">
      <BatchSummary
        batches={batches}
        loading={batchesLoading}
        message={batchesMessage}
        employees={employees}
        loggedIn={loggedIn}
      />
      <ConfirmationQueue
        batches={batches}
        backendConfig={backendConfig}
        employees={employees}
        onBatchChange={onBatchChange}
        showToast={showToast}
      />
      {!tasks.length ? (
        <div className="empty-state">
          <strong>Antrean tugas manual masih kosong.</strong>
          <p>Tutup panel ini, klik employee di kantor, lalu kirim tugas pertamamu. Pekerjaan rutin tiap employee ada di tab Tugas panelnya masing-masing.</p>
        </div>
      ) : null}
    <div className="accordion-stack">
      {ORDER.map((status) => {
        const group = tasks
          .filter((task) => task.status === status)
          .slice()
          .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return (
          <details className="accordion" key={status} open={status === 'persetujuan' || status === 'dikerjakan'}>
            <summary>{STATUS[status]} <span>{group.length}</span></summary>
            <div className="accordion-body task-list">
              {group.length ? group.map((task) => {
                const employee = employeeById(task.employeeId);
                return (
                  <article className="task" key={task.id}>
                    <div className="task-main">
                      <h3>{task.title}</h3>
                      <div className="task-meta">
                        <span className="employee-tag" style={{ '--employee': employee.color }}>{employee.name} · {employee.role}</span>
                        <span>Prioritas {PRIORITY[task.priority] ?? task.priority}</span>
                        {task.source === 'kuro' ? <span>Dari Kuro</span> : <span>Lokal</span>}
                        {(task.sensitive || task.status === 'persetujuan') ? <span className="status status-persetujuan">Butuh persetujuan</span> : null}
                        {task.issueUrl ? <a href={task.issueUrl} target="_blank" rel="noreferrer">Issue</a> : null}
                        <time>{new Date(task.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</time>
                      </div>
                      {task.instruction ? <p>{task.instruction}</p> : null}
                      {task.result ? <div className="task-result"><strong>Catatan:</strong> {task.result}</div> : null}
                    </div>
                    <div className="task-actions">
                      <select aria-label={`Ubah status ${task.title}`} value={task.status} onChange={(e) => onStatusChange(task.id, e.target.value)}>
                        {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      {task.status === 'persetujuan' ? (
                        <>
                          <button type="button" className="button approve" onClick={() => onApprove(task)}>Setujui</button>
                          <button type="button" className="button reject" onClick={() => onReject(task)}>Tolak</button>
                        </>
                      ) : null}
                      <button type="button" className="icon-button" aria-label={`Hapus tugas ${task.title}`} onClick={() => onDelete(task.id)}><Trash2 aria-hidden="true" /></button>
                    </div>
                  </article>
                );
              }) : <p className="empty-copy">Tidak ada tugas dengan status ini.</p>}
            </div>
          </details>
        );
      })}
    </div>
    </div>
  );
}
