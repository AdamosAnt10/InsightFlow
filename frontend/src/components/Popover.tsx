import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Κουμπί που ανοίγει μικρό πλαίσιο. Κλείνει με Esc, κλικ έξω ή όταν η εστίαση φύγει. */
export function Popover({ label, button, buttonClass, panelClass, children }: {
  label: string; button: ReactNode; buttonClass: string; panelClass: string; children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('focusin', away); };
  }, [open]);
  return (
    <div ref={root} className="relative" onKeyDown={(e) => {
      if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    }}>
      <button ref={trigger} type="button" className={buttonClass} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className={`absolute z-30 rounded-2xl border border-edge bg-surface text-ink shadow-xl ${panelClass}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}
