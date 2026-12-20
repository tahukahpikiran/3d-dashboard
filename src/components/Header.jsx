import { BarChart3, CalendarDays, Clapperboard, Database, ListTodo, Pause, Play } from 'lucide-react';

export default function Header({ activeCount, approvalCount, productionCount, motionEnabled, onToggleMotion, onOpen }) {
  return (
    <header className="topbar">
      <div className="brand">
        <img className="brand-logo" src={`${import.meta.env.BASE_URL}logo-tahukah-pikiran.svg`} alt="" />
        <div className="brand-copy">
          <h1>Tahukah Pikiran</h1>
          <p>Kantor produksi</p>
        </div>
      </div>
      <nav className="topbar-actions" aria-label="Panel dashboard">
        <button className="nav-button" type="button" aria-pressed={motionEnabled} onClick={onToggleMotion}>
          {motionEnabled ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          Gerak <span>{motionEnabled ? 'Hidup' : 'Mati'}</span>
        </button>
        <button className="nav-button" type="button" onClick={() => onOpen('tasks')}>
          <ListTodo aria-hidden="true" />
          Tugas <span>{activeCount}</span>
        </button>
        <button className="nav-button" type="button" onClick={() => onOpen('production')}>
          <Clapperboard aria-hidden="true" />
          Produksi {productionCount ? <span>{productionCount} final siap ditinjau</span> : null}
        </button>
        <button className="nav-button" type="button" onClick={() => onOpen('schedule')}>
          <CalendarDays aria-hidden="true" />
          Jadwal
        </button>
        <button className="nav-button" type="button" onClick={() => onOpen('evaluation')}>
          <BarChart3 aria-hidden="true" />
          Evaluasi
        </button>
        <button className="nav-button" type="button" onClick={() => onOpen('data')}>
          <Database aria-hidden="true" />
          Data {approvalCount ? <span>{approvalCount} perlu keputusan</span> : null}
        </button>
      </nav>
    </header>
  );
}
