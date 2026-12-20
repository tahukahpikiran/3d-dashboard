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
        <div><h2>Kantor divisi Tahukah Pikiran</h2></div>
        <p className="hint">Employee berjalan antar-ruang dan beraktivitas sesuai divisinya. Klik employee atau ruangannya untuk memilih.</p>
      </div>
      <div ref={officeRef} className="office" aria-label="Kantor 3D dengan ruangan divisi dan employee yang berjalan serta beraktivitas" />
      <div className="employee-chips">
        {employees.map((employee) => (
          <button
            type="button"
            key={employee.id}
            className={`employee-chip ${employee.id === selectedEmployeeId ? 'active' : ''}`}
            onClick={() => onSelect(employee.id)}
          >
            <strong>{employee.name}</strong>
            <span>{employee.division}</span>
          </button>
        ))}
      </div>
    </article>
  );
}
