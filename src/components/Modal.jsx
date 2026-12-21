import { Suspense, useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export default function Modal({ open, title, description, onClose, children, wide = false, side = null, className = '' }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      closeRef.current?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className={`modal ${wide ? 'modal-wide' : ''} ${side ? `modal-side modal-side-${side}` : ''} ${className}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
    >
      <div className="modal-panel">
        <header className="modal-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description ? <p>{description}</p> : null}
          </div>
          <button ref={closeRef} className="modal-close" type="button" onClick={onClose} aria-label="Tutup">
            <X aria-hidden="true" />
          </button>
        </header>
        <div className="modal-body">
          {/* Panel modal di-lazy (React.lazy di App.jsx); fallback hanya
              tampil sesaat saat chunk panel pertama kali diunduh. */}
          <Suspense fallback={<p className="empty-copy">Memuat panel…</p>}>{children}</Suspense>
        </div>
      </div>
    </dialog>
  );
}
