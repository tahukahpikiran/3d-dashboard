import { useEffect, useRef, useState } from 'react';
import { PRIORITY, STATUS } from '../constants.js';
import { ClipboardList, ListTodo, Send } from 'lucide-react';

export default function EmployeePanel({ employee, status, tasks, onCreateTask }) {
  const [title, setTitle] = useState('');
  const [instruction, setInstruction] = useState('');
  const [priority, setPriority] = useState('normal');
  const [tab, setTab] = useState('task');
  const titleRef = useRef(null);

  useEffect(() => { setTitle(''); setInstruction(''); setPriority('normal'); setTab('task'); }, [employee.id]);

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

      <div className="tabs">
        <div className="tab-list" role="tablist" aria-label={`Menu ${employee.name}`}>
          <button type="button" role="tab" aria-selected={tab === 'task'} className={`tab-button ${tab === 'task' ? 'active' : ''}`} onClick={() => setTab('task')}><Send aria-hidden="true" />Beri tugas</button>
          <button type="button" role="tab" aria-selected={tab === 'role'} className={`tab-button ${tab === 'role' ? 'active' : ''}`} onClick={() => setTab('role')}><ClipboardList aria-hidden="true" />Tanggung jawab</button>
          <button type="button" role="tab" aria-selected={tab === 'tasks'} className={`tab-button ${tab === 'tasks' ? 'active' : ''}`} onClick={() => setTab('tasks')}><ListTodo aria-hidden="true" />Tugas ({tasks.length})</button>
        </div>
      {tab === 'task' ? <div className="tab-panel" role="tabpanel">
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
            <button className="button primary wide" type="submit"><Send aria-hidden="true" />Kirim ke {employee.name}</button>
          </form>
      </div> : null}
      {tab === 'role' ? <div className="tab-panel" role="tabpanel">
          <ul className="responsibilities">
            {employee.responsibilities.map((item) => <li key={item}>{item}</li>)}
          </ul>
      </div> : null}
      {tab === 'tasks' ? <div className="tab-panel" role="tabpanel">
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
      </div> : null}
      </div>
    </div>
  );
}
