import { useEffect, useRef, useState } from 'react';
import { BarChart3, CalendarDays, Database, ListTodo, Menu, Pause, Play, X } from 'lucide-react';

export default function Header({ activeCount, approvalCount, productionCount, motionEnabled, onToggleMotion, onOpen }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onPointerDown = (event) => {
      if (!headerRef.current?.contains(event.target)) setMenuOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const openPanel = (panel) => {
    setMenuOpen(false);
    onOpen(panel);
  };

  return (
    <header className="topbar" ref={headerRef}>
      <div className="brand">
        <img className="brand-logo" src={`${import.meta.env.BASE_URL}logo-tahukah-pikiran.svg`} alt="" />
        <div className="brand-copy">
          <h1>Tahukah Pikiran</h1>
          <p>Kantor produksi</p>
        </div>
      </div>
      <button
        className="hamburger-button"
        type="button"
        aria-expanded={menuOpen}
        aria-controls="topbar-menu"
        aria-label={menuOpen ? 'Tutup menu' : 'Buka menu'}
        onClick={() => setMenuOpen((value) => !value)}
      >
        {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        {productionCount ? (
          <span className="hamburger-badge" aria-label={`${productionCount} perlu keputusan`}>{productionCount}</span>
        ) : null}
      </button>
      <nav id="topbar-menu" className={`topbar-actions ${menuOpen ? 'open' : ''}`} aria-label="Panel dashboard">
        <button className="nav-button nav-motion" type="button" aria-pressed={motionEnabled} onClick={() => { setMenuOpen(false); onToggleMotion(); }}>
          {motionEnabled ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          Gerak <span>{motionEnabled ? 'Hidup' : 'Mati'}</span>
        </button>
        <button className="nav-button nav-tasks" type="button" onClick={() => openPanel('tasks')}>
          <ListTodo aria-hidden="true" />
          Tugas <span>{activeCount}</span>
          {productionCount ? <span className="nav-final-badge">{productionCount} perlu keputusan</span> : null}
          {approvalCount ? <span>{approvalCount} persetujuan tugas</span> : null}
        </button>
        <button className="nav-button nav-schedule" type="button" onClick={() => openPanel('schedule')}>
          <CalendarDays aria-hidden="true" />
          Jadwal
        </button>
        <button className="nav-button nav-evaluation" type="button" onClick={() => openPanel('evaluation')}>
          <BarChart3 aria-hidden="true" />
          Evaluasi
        </button>
        <button className="nav-button nav-data" type="button" onClick={() => openPanel('data')}>
          <Database aria-hidden="true" />
          Data
        </button>
      </nav>
    </header>
  );
}
