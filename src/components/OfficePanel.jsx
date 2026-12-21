import { useEffect, useRef, useState } from 'react';
import { Clapperboard, Crosshair, Maximize, Minimize, Minus, Move, Music, Plus } from 'lucide-react';
import { lofiOn, onLofiState, toggleLofi } from '../lofi.js';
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

export default function OfficePanel({ employees, selectedEmployeeId, statusByEmployee, activityLabelByEmployee = {}, routineCountByEmployee = {}, motionEnabled, focusedEmployeeId, onSelect }) {
  const officeRef = useRef(null);
  const officeApiRef = useRef(null);
  const stageRef = useRef(null);
  const [cinematicOn, setCinematicOn] = useState(false);
  const [musicOn, setMusicOn] = useState(() => lofiOn());
  const [musicBusy, setMusicBusy] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;

  useEffect(() => {
    const office = createOffice(officeRef.current, employees, (id) => selectRef.current(id));
    officeApiRef.current = office;
    return () => { office.destroy(); officeApiRef.current = null; };
  }, [employees]);

  useEffect(() => { officeApiRef.current?.select(selectedEmployeeId); }, [selectedEmployeeId]);
  useEffect(() => { officeApiRef.current?.setStatuses(statusByEmployee); }, [statusByEmployee]);
  useEffect(() => { officeApiRef.current?.setActivityLabels(activityLabelByEmployee); }, [activityLabelByEmployee]);
  useEffect(() => { officeApiRef.current?.setMotionEnabled(motionEnabled); }, [motionEnabled]);
  useEffect(() => { officeApiRef.current?.setFocused(focusedEmployeeId); if (focusedEmployeeId) setCinematicOn(false); }, [focusedEmployeeId]);
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => onLofiState(setMusicOn), []);
  const toggleMusic = async () => {
    if (musicBusy) return;
    setMusicBusy(true);
    try {
      setMusicOn(await toggleLofi());
    } catch {
      setMusicOn(false);
    } finally {
      setMusicBusy(false);
    }
  };
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await stageRef.current?.requestFullscreen();
    } catch { /* browser menolak */ }
  };

  return (
    <section ref={stageRef} className="office-stage" aria-label="Kantor Tahukah Pikiran">
      <div ref={officeRef} className="office" aria-label="Tujuh ruangan divisi dalam satu baris, menghadap ke depan, dengan employee yang berjalan dan beraktivitas" />
      <div className="camera-tools" aria-label="Kontrol kamera">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => officeApiRef.current?.zoomBy(0.72)}><Plus aria-hidden="true" /></button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => officeApiRef.current?.zoomBy(1.38)}><Minus aria-hidden="true" /></button>
        <button type="button" aria-label="Fit zoom seluruh ruangan" title="Fit zoom" onClick={() => { setCinematicOn(false); officeApiRef.current?.fitView(); }}><Crosshair aria-hidden="true" /></button>
        <button type="button" aria-label="Animasi cinematic ruangan ke ruangan" title="Cinematic" aria-pressed={cinematicOn} className={cinematicOn ? 'active' : ''} onClick={() => setCinematicOn(Boolean(officeApiRef.current?.toggleCinematic()))}><Clapperboard aria-hidden="true" /></button>
        <button type="button" aria-label={fullscreen ? 'Keluar full screen' : 'Full screen'} title="Full screen" onClick={toggleFullscreen}>{fullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}</button>
        <button type="button" aria-label={musicBusy ? 'Menyiapkan musik piano ala Ghibli' : musicOn ? 'Matikan musik piano ala Ghibli' : 'Hidupkan musik piano ala Ghibli'} title={musicBusy ? 'Menyiapkan musik…' : musicOn ? 'Musik piano ala Ghibli mati' : 'Musik piano ala Ghibli hidup'} aria-pressed={musicOn} aria-busy={musicBusy} disabled={musicBusy} className={musicOn ? 'active' : ''} onClick={toggleMusic}><Music aria-hidden="true" /></button>
      </div>
      <p className="office-hint"><Move aria-hidden="true" /><span className="office-hint-full">Geser untuk melihat ruangan. Klik employee untuk memberi tugas.</span><span className="office-hint-short">Geser untuk melihat ruangan</span></p>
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
                <small title={activityLabelByEmployee[employee.id] || undefined}>{activityLabelByEmployee[employee.id] || (status === 'siap' ? SHORT_ROLE[employee.id] : STATUS[status])}</small>
              </span>
              {routineCountByEmployee[employee.id] ? (
                <span className="dock-routine-badge" aria-label={`${routineCountByEmployee[employee.id]} pekerjaan rutin aktif`}>
                  {routineCountByEmployee[employee.id]}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
