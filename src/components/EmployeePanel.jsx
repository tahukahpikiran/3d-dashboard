import { useEffect, useRef, useState } from 'react';
import { PRIORITY, STATUS } from '../constants.js';

export default function EmployeePanel({ employee, status, tasks, onCreateTask }) {
  const [title, setTitle] = useState('');
  const [instruction, setInstruction] = useState('');
  const [priority, setPriority] = useState('normal');
  const titleRef = useRef(null);

  useEffect(() => { setTitle(''); setInstruction(''); setPriority('normal'); }, [employee.id]);

  async function submit(event) {
    event.preventDefault();
    if (!title.trim()) return;
    await onCreateTask({ title: title.trim(), instruction: instruction.trim(), priority });
    setTitle(''); setInstruction(''); setPriority('normal');
  }

  return (
    <div className="employee-panel">
      <div className="employee-hero" style={{ '--employee': employee.color, '--accent': employee.accent }}>
        <div className="avatar" aria-hidden="true" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}avatars.svg)`, backgroundPosition: employee.avatarPosition }} />
        <div>
          <p>{tasks.length} tugas tercatat</p>
          <span className={`status status-${status}`}>{status === 'siap' ? 'Siap menerima tugas' : STATUS[status]}</span>
        </div>
      </div>

      <details className="accordion" open>
        <summary>Beri tugas</summary>
        <div className="accordion-body">
          <div className="templates">
            {employee.templates.map((template) => (
              <button type="button" key={template} onClick={() => { setTitle(template); titleRef.current?.focus(); }}>
                {template}
              </button>
            ))}
          </div>
          <form className="task-form" onSubmit={submit}>
            <label>Judul tugas
              <input ref={titleRef} required maxLength="120" placeholder="Apa yang harus dikerjakan?" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>Instruksi
              <textarea rows="4" placeholder="Konteks, batasan, dan hasil yang kamu harapkan." value={instruction} onChange={(e) => setInstruction(e.target.value)} />
            </label>
            <label>Prioritas
              <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="rendah">Rendah</option>
                <option value="normal">Normal</option>
                <option value="tinggi">Tinggi</option>
              </select>
            </label>
            <button className="button primary wide" type="submit">Kirim ke {employee.name}</button>
          </form>
        </div>
      </details>

      <details className="accordion">
        <summary>Tanggung jawab</summary>
        <div className="accordion-body">
          <ul className="responsibilities">
            {employee.responsibilities.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </div>
      </details>

      <details className="accordion">
        <summary>Tugas {employee.name} <span>{tasks.length}</span></summary>
        <div className="accordion-body">
          {tasks.length ? (
            <ul className="employee-tasks">
              {tasks.slice().reverse().map((task) => (
                <li key={task.id}>
                  <div><strong>{task.title}</strong><small>Prioritas {PRIORITY[task.priority] ?? task.priority}</small></div>
                  <span className={`status status-${task.status}`}>{STATUS[task.status]}</span>
                </li>
              ))}
            </ul>
          ) : <p className="empty-copy">Belum ada tugas untuk {employee.name}.</p>}
        </div>
      </details>
    </div>
  );
}
