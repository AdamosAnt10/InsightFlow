import { useState } from 'react';
import { errorText } from '../lib/format';
import { useWorkspace } from '../lib/workspace';
import { api } from '../services/client';
import { t } from '../lib/i18n';
import { Notice } from './ui';

/** Φορτώνει τις demo πωλήσεις, για όποιον δεν έχει πρόχειρο δικό του αρχείο. */
export function DemoButton({ onDone }: { onDone?: () => void }) {
  const { upsert, selectDataset } = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    setBusy(true); setError(null);
    try {
      const d = await api.addDemo();
      upsert(d); selectDataset(String(d.id)); onDone?.();
    } catch (e) { setError(errorText(e)); setBusy(false); }
  };
  return (
    <>
      <button type="button" className="btn self-center" disabled={busy} onClick={load}>{busy ? t('Loading…', 'Φορτώνονται…') : t('Try with sample data', 'Δοκίμασε με έτοιμα δεδομένα')}</button>
      {error && <Notice kind="error">{error}</Notice>}
    </>
  );
}
