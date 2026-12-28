import { useId, useState, type ReactNode } from 'react';
import { t } from '../lib/i18n';
import { Icon, IconTile, type IconName, type Tone } from './Icon';

export const PageHead = ({ title, icon, tone, children }: { title: string; icon: IconName; tone?: Tone; children?: ReactNode }) => (
  <header className="flex items-center gap-4"><IconTile name={icon} tone={tone} /><div className="min-w-0"><h1>{title}</h1>{children && <p className="break-words text-muted">{children}</p>}</div></header>
);

export function Notice({ kind = 'info', children, onRetry }: { kind?: 'info' | 'error' | 'ok'; children: ReactNode; onRetry?: () => void }) {
  return (
    <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <span aria-hidden="true">{kind === 'error' ? '⚠' : kind === 'ok' ? '✓' : 'ℹ'}</span>
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {onRetry && <button type="button" className="btn btn-small" onClick={onRetry}>{t('Try again', 'Δοκίμασε ξανά')}</button>}
    </div>
  );
}

export function Select({ label, value, onChange, options, disabled }: {
  label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** Τίτλος γραφήματος με τις επιλογές του κρυμμένες πίσω από ένα κουμπί. */
export function EditableHead({ title, children }: { title: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className="flex items-start justify-between gap-3"><h2 className="min-w-0 break-words">{title}</h2><EditButton open={open} controls={id} onClick={() => setOpen(!open)} /></div>
      <div id={id} hidden={!open} className="print:hidden"><div className="filter-row">{children}</div></div>
    </>
  );
}
export const EditButton = ({ open, controls, onClick }: { open: boolean; controls: string; onClick: () => void }) => (
  <button type="button" className="btn btn-small shrink-0 gap-1.5 self-center print:hidden" aria-expanded={open} aria-controls={controls} onClick={onClick}><Icon name="edit" className="size-4" />{open ? t('Close', 'Κλείσιμο') : t('Edit', 'Επεξεργασία')}</button>
);

export const asOptions = (names: string[]) => names.map((n) => ({ value: n, label: n }));

/** Σφάλμα, πρώτη φόρτωση ή περιεχόμενο. Στην ανανέωση το παλιό περιεχόμενο μένει αχνό. */
export function Loadable<T>({ query, children, height = 220 }: {
  query: { data: T | null; error: string | null; loading: boolean; reload: () => void };
  children: (data: T) => ReactNode;
  height?: number;
}) {
  if (query.error) return <Notice kind="error" onRetry={query.reload}>{query.error}</Notice>;
  if (query.data === null) return query.loading ? <div className="loading" style={{ minHeight: height }} role="status">{t('Loading…', 'Φόρτωση…')}</div> : null;
  return <div className={query.loading ? 'refreshing opacity-50 transition-opacity delay-100 motion-reduce:transition-none' : undefined} aria-busy={query.loading}>{children(query.data)}</div>;
}
