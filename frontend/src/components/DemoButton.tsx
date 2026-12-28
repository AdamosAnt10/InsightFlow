import { useState } from 'react';
import { errorText } from '../lib/format';
import { useWorkspace } from '../lib/workspace';
import { api, type DemoKind } from '../services/client';
import { t } from '../lib/i18n';
import { Notice } from './ui';

/** Φορτώνει έτοιμα φανταστικά δεδομένα, για όποιον δεν έχει πρόχειρο δικό του αρχείο. */
const KINDS: { kind: DemoKind; label: string }[] = [
  { kind: 'sales', label: t('Sales', 'Πωλήσεις') }, { kind: 'staff', label: t('Staff', 'Προσωπικό') }, { kind: 'stock', label: t('Stock', 'Αποθήκη') },
];

export function DemoButton({ onDone }: { onDone?: () => void }) {
  const { upsert, selectDataset } = useWorkspace();
  const [busy, setBusy] = useState<DemoKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async (kind: DemoKind) => {
    setBusy(kind); setError(null);
    try {
      const d = await api.addDemo(kind);
      upsert(d); selectDataset(String(d.id)); onDone?.();
    } catch (e) { setError(errorText(e)); setBusy(null); }
  };
  return (
    <>
      <div className="flex flex-col items-center gap-2 self-center" role="group" aria-label={t('Sample data', 'Έτοιμα δεδομένα')}>
        <p className="hint">{t('Or try with sample data:', 'Ή δοκίμασε με έτοιμα δεδομένα:')}</p>
        <div className="flex flex-wrap justify-center gap-2">{KINDS.map(({ kind, label }) => (
          <button key={kind} type="button" className="btn" disabled={!!busy} onClick={() => load(kind)}>{busy === kind ? t('Loading…', 'Φορτώνονται…') : label}</button>
        ))}</div>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
    </>
  );
}
