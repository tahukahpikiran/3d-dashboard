export default function Header({ backendConnected, onExport, onImport }) {
  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark" aria-hidden="true"><span>TP</span></div>
        <div>
          <h1>Ruang produksi Tahukah Pikiran</h1>
          <p className="brand-note">Monitoring harian, antrean tugas, dan keputusan persetujuan.</p>
        </div>
      </div>
      <div className="topbar-actions">
        <span className="mode-pill">{backendConnected ? 'Backend terhubung via konfigurasi' : 'Mode lokal • localStorage'}</span>
        <button className="button ghost" type="button" onClick={onExport}>Export JSON</button>
        <label className="button ghost file-button">
          Import JSON
          <input type="file" accept="application/json" hidden onChange={onImport} />
        </label>
      </div>
    </header>
  );
}
