import { useMemo, useState } from 'react';
import { PRIORITY, STATUS } from '../constants.js';

export default function TaskBoard({ tasks, employees, onStatusChange, onApprove, onReject, onDelete }) {
  const [filter, setFilter] = useState('semua');
  const visible = useMemo(() => tasks
    .filter((task) => filter === 'semua' || task.status === filter)
    .slice()
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)), [tasks, filter]);
  const employeeById = (id) => employees.find((employee) => employee.id === id) ?? employees[0];

  return (
    <article className="card task-card">
      <div className="card-heading">
        <div><h2>Antrean produksi</h2></div>
        <select aria-label="Filter status tugas" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="semua">Semua status</option>
          {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div className="task-list">
        {visible.length ? visible.map((task) => {
          const employee = employeeById(task.employeeId);
          return (
            <article className={`task status-border-${task.status}`} key={task.id}>
              <div className="task-main">
                <div className="task-meta">
                  <span className="employee-tag" style={{ '--employee': employee.color }}>{employee.name} · {employee.role}</span>
                  <span>Prioritas {PRIORITY[task.priority] ?? task.priority}</span>
                  <time>{new Date(task.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</time>
                </div>
                <h3>{task.title}</h3>
                {task.instruction ? <p>{task.instruction}</p> : null}
                {task.result ? <div className="task-result"><strong>Hasil/catatan:</strong> {task.result}</div> : null}
              </div>
              <div className="task-actions">
                <select aria-label={`Ubah status ${task.title}`} value={task.status} onChange={(e) => onStatusChange(task.id, e.target.value)}>
                  {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {task.status === 'persetujuan' ? (
                  <>
                    <button type="button" className="button approve" onClick={() => onApprove(task.id)}>Setujui</button>
                    <button type="button" className="button reject" onClick={() => onReject(task.id)}>Minta revisi</button>
                  </>
                ) : null}
                <button type="button" className="icon-button" aria-label="Hapus tugas" onClick={() => onDelete(task.id)}>×</button>
              </div>
            </article>
          );
        }) : (
          <div className="empty-state">
            <strong>Belum ada tugas pada filter ini.</strong>
            <p>Pilih employee di kantor 3D, lalu kirim instruksi pertamamu.</p>
          </div>
        )}
      </div>
    </article>
  );
}
