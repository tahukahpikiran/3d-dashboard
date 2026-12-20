import { useEffect, useRef } from 'react';
import { createOffice } from '../three/officeScene.js';

export default function OfficePanel({ employees, selectedEmployeeId, statusByEmployee, onSelect }) {
  const officeRef = useRef(null);
  const officeApiRef = useRef(null);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;

  useEffect(() => {
    const office = createOffice(officeRef.current, employees, (id) => selectRef.current(id));
    officeApiRef.current = office;
    return () => { office.destroy(); officeApiRef.current = null; };
  }, [employees]);

  useEffect(() => { officeApiRef.current?.select(selectedEmployeeId); }, [selectedEmployeeId]);
  useEffect(() => { officeApiRef.current?.setStatuses(statusByEmployee); }, [statusByEmployee]);

  return (
    <article className="card office-card">
      <div className="card-heading">
        <div><h2>Meja kerja tim</h2></div>
        <p className="hint">Seret untuk memutar. Scroll untuk zoom. Klik meja untuk memilih penanggung jawab.</p>
      </div>
      <div ref={officeRef} className="office" aria-label="Kantor 3D employee Tahukah Pikiran" />
      <div className="employee-chips">
        {employees.map((employee) => (
          <button
            type="button"
            key={employee.id}
            className={`employee-chip ${employee.id === selectedEmployeeId ? 'active' : ''}`}
            onClick={() => onSelect(employee.id)}
          >
            <span className="dot" style={{ background: employee.color }} />
            {employee.name} · {employee.role}
          </button>
        ))}
      </div>
    </article>
  );
}
