import { useEffect, useRef, useState } from 'react';
import { STATUS } from '../constants.js';

export default function EmployeePanel({ employee, status, taskCount, onCreateTask }) {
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
    <aside className="card employee-panel">
      <div className="employee-hero" style={{ '--employee': employee.color, '--accent': employee.accent }}>
        <div className="avatar" aria-hidden="true">{employee.name.slice(0, 1)}</div>
        <div>
          <p className="employee-role">{employee.division}</p>
          <h2>{employee.name}</h2>
          <span className={`status status-${status}`}>{status === 'siap' ? 'Siap menerima tugas' : STATUS[status]}</span>
        </div>
      </div>

      <h3>Tanggung jawab</h3>
      <ul className="responsibilities">
        {employee.responsibilities.map((item) => <li key={item}>{item}</li>)}
      </ul>

      <h3>Beri tugas</h3>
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
        <label>Instruksi detail
          <textarea rows="4" placeholder="Konteks, batasan, hasil yang diharapkan..." value={instruction} onChange={(e) => setInstruction(e.target.value)} />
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

      <div className="mini-summary">
        <strong>{taskCount}</strong>
        <span>tugas tercatat untuk {employee.name}</span>
      </div>
    </aside>
  );
}
