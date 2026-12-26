import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { errorText } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { EMPTY_SCOPE } from '../lib/workspace';
import { api } from '../services/client';
import type { Dataset, Insights } from '../services/types';
import { Robot } from './Art';
import { Icon } from './Icon';
import { t } from '../lib/i18n';
import { Loadable, Notice } from './ui';

export const Waiting = ({ children }: { children: string }) => (
  <p className="flex items-center gap-3" role="status"><span className="size-5 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent motion-reduce:animate-none" aria-hidden="true" />{children}</p>
);

/** Η σύνοψη ζητείται μόνο με κλικ: κάθε κλήση μετρά στο όριο χρήσης του AI. */
export function AiCard({ dataset }: { dataset: Dataset | null }) {
  const navigate = useNavigate();
  const status = useQuery((s) => api.aiStatus(s), []);
  const [state, setState] = useState<{ busy: boolean; data?: Insights; error?: string }>({ busy: false });
  const [question, setQuestion] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const load = async () => {
    const c = new AbortController(); abort.current = c;
    setState({ busy: true });
    try { const data = await api.insights(dataset!.id, EMPTY_SCOPE, c.signal); if (!c.signal.aborted) setState({ busy: false, data }); }
    catch (e) { if (!c.signal.aborted) setState({ busy: false, error: errorText(e) }); }
  };
  const ask = (e: FormEvent) => { e.preventDefault(); if (question.trim()) navigate('/ai', { state: { question: question.trim() } }); };

  return (
    <section className="card bg-linear-to-br from-[#eeebff] to-[#d9e0ff] dark:from-[#241f4a] dark:to-[#1a2750]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5"><Icon name="bot" className="size-6 text-[#5b3fd6] dark:text-[#b9a9ff]" />{t('AI assistant', 'AI βοηθός')}</h2>
        <Link className="more" to="/ai">{t('Open', 'Άνοιγμα')}<Icon name="arrow" className="size-4" /></Link>
      </div>
      <div className="flex items-end gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="rounded-xl border border-edge bg-surface/75 p-4">
            <Loadable query={status} height={90}>
              {(s) => (!s.enabled ? <p>{t('AI is off because no key has been set in the backend.', 'Το AI δεν είναι ενεργό, γιατί δεν έχει οριστεί κλειδί στο backend.')}</p>
                : !dataset ? <p>{t('Upload a file to ask the AI for a summary.', 'Ανέβασε ένα αρχείο για να ζητήσεις σύνοψη από το AI.')}</p> : (
                  <div className="flex flex-col gap-3" aria-live="polite">
                    <h3 className="flex items-center gap-2 font-semibold text-[#5b3fd6] dark:text-[#b9a9ff]"><Icon name="bulb" className="size-5" />{t('Data summary', 'Σύνοψη δεδομένων')}</h3>
                    {state.busy ? <Waiting>{t('The AI is analysing the data. This can take up to 30 seconds.', 'Το AI αναλύει τα δεδομένα. Μπορεί να πάρει έως 30 δευτερόλεπτα.')}</Waiting> : (
                      <>
                        {state.error && <Notice kind="error">{state.error}</Notice>}
                        {state.data ? (
                          <div className="max-h-52 overflow-y-auto" tabIndex={0} role="region" aria-label={t('AI summary', 'Σύνοψη από το AI')}><p className="break-words whitespace-pre-wrap">{state.data.summary}</p><ul className="mt-2 list-disc pl-5">{state.data.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul></div>
                        ) : !state.error && <p>{t(`Ask for a short analysis of “${dataset.name}”.`, `Ζήτησε μια σύντομη ανάλυση για το «${dataset.name}».`)}</p>}
                        <button type="button" className="btn btn-small" onClick={load}>{state.data ? t('New summary', 'Νέα σύνοψη') : t('Create summary', 'Δημιουργία σύνοψης')}</button>
                      </>
                    )}
                  </div>
                ))}
            </Loadable>
          </div>
          {status.data?.enabled && dataset && (
            <form className="relative" onSubmit={ask}>
              <input className="w-full pr-12" aria-label={t('Question for the AI assistant', 'Ερώτηση για τον AI βοηθό')} placeholder={t('Ask a question…', 'Κάνε μια ερώτηση…')} maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} />
              <button className="absolute top-0 right-1 grid size-9.5 place-items-center text-accent-ink" aria-label={t('Continue to the AI assistant', 'Συνέχεια στον AI βοηθό')}><Icon name="arrow" /></button>
            </form>
          )}
        </div>
        <Robot className="hidden w-32 shrink-0 sm:block" />
      </div>
    </section>
  );
}
