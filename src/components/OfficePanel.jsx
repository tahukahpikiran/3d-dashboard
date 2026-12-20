import { useEffect, useRef } from 'react';
import { createOffice } from '../three/officeScene.js';
import { STATUS } from '../constants.js';

const SHORT_ROLE = {
  'riset-naskah': 'Riset & Naskah',
  animator: 'Animator',
  qc: 'QC',
  scheduler: 'Scheduler',
  monitor: 'Monitor',
  analis: 'Analis',
  'long-form': 'Long-Form',
};

export default function OfficePanel({ employees, selectedEmployeeId, statusByEmployee, motionEnabled, focusedEmployeeId, onSelect }) {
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
  useEffect(() => { officeApiRef.current?.setMotionEnabled(motionEnabled); }, [motionEnabled]);
  useEffect(() => { officeApiRef.current?.setFocused(focusedEmployeeId); }, [focusedEmployeeId]);

  return (
    <section className="office-stage" aria-label="Kantor Tahukah Pikiran">
      <div ref={officeRef} className="office" aria-label="Tujuh ruangan divisi dalam satu baris, menghadap ke depan, dengan employee yang berjalan dan beraktivitas" />
      <p className="office-hint">Geser untuk melihat ruangan. Klik employee untuk memberi tugas.</p>
      <div className="employee-dock" aria-label="Pilih employee">
        {employees.map((employee) => {
          const status = statusByEmployee[employee.id] ?? 'siap';
          return (
            <button
              type="button"
              key={employee.id}
              className={`employee-chip ${employee.id === selectedEmployeeId ? 'active' : ''}`}
              style={{ '--employee': employee.color, '--accent': employee.accent }}
              onClick={() => onSelect(employee.id)}
            >
              <span className="employee-avatar" aria-hidden="true" style={{ backgroundImage: `url(${import.meta.env.BASE_URL}avatars.svg)`, backgroundPosition: employee.avatarPosition }} />
              <span className="employee-chip-text">
                <strong>{employee.name}</strong>
                <small>{status === 'siap' ? SHORT_ROLE[employee.id] : STATUS[status]}</small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
