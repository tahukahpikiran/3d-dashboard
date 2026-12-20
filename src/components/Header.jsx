export default function Header({ activeCount, approvalCount, motionEnabled, onToggleMotion, onOpen }) {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true">TP</div>
        <div>
          <h1>Tahukah Pikiran</h1>
          <p>Kantor produksi</p>
        </div>
      </div>
      <nav className="topbar-actions" aria-label="Panel dashboard">
        <button className="nav-button" type="button" aria-pressed={motionEnabled} onClick={onToggleMotion}>
          Gerak <span>{motionEnabled ? 'Hidup' : 'Mati'}</span>
        </button>
        <button className="nav-button" type="button" onClick={() => onOpen('tasks')}>
          Tugas <span>{activeCount}</span>
        </button>
        <button className="nav-button" type="button" onClick={() => onOpen('schedule')}>Jadwal</button>
        <button className="nav-button" type="button" onClick={() => onOpen('evaluation')}>Evaluasi</button>
        <button className="nav-button" type="button" onClick={() => onOpen('data')}>
          Data {approvalCount ? <span>{approvalCount} perlu keputusan</span> : null}
        </button>
      </nav>
    </header>
  );
}
