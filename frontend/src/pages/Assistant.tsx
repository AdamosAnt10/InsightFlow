import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { Waiting } from '../components/AiCard';
import { api } from '../services/client';
import type { Insights } from '../services/types';
import { Loadable, Notice, PageHead } from '../components/ui';
import { errorText } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { useDataset } from '../lib/workspace';
import { t } from '../lib/i18n';

interface Turn { id: number; question: string; answer?: string; error?: string }

/** Το κείμενο του AI μπαίνει πάντα ως απλό κείμενο μέσα από το React, ποτέ ως HTML. */
function Tools() {
  const { dataset, scope } = useDataset();
  const [insights, setInsights] = useState<{ data?: Insights; error?: string; busy: boolean; stale?: boolean }>({ busy: false });
  const [turns, setTurns] = useState<Turn[]>([]);
  // Η ερώτηση από την Αρχική μπαίνει στο πεδίο και στέλνεται μόνο όταν το πατήσει ο χρήστης.
  const incoming = (useLocation().state as { question?: string } | null)?.question ?? '';
  const [question, setQuestion] = useState(incoming);
  const abort = useRef(new AbortController());
  useEffect(() => {
    abort.current = new AbortController();
    return () => abort.current.abort();
  }, []);
  // Όταν αλλάζουν τα φίλτρα, η παλιά σύνοψη δεν τα περιγράφει πια.
  useEffect(() => setInsights((i) => (i.data ? { ...i, stale: true } : i)), [scope]);
  const waiting = turns.some((t) => t.answer === undefined && t.error === undefined);

  const load = async () => {
    const { signal } = abort.current;
    setInsights({ busy: true });
    try { const data = await api.insights(dataset.id, scope, signal); if (!signal.aborted) setInsights({ data, busy: false }); }
    catch (e) { if (!signal.aborted) setInsights({ error: errorText(e), busy: false }); }
  };
  const ask = async (e: FormEvent) => {
    e.preventDefault();
    const text = question.trim();
    if (!text || waiting) return;
    const { signal } = abort.current;
    const id = turns.length;
    setTurns([...turns, { id, question: text }]); setQuestion('');
    const finish = (p: Partial<Turn>) => { if (!signal.aborted) setTurns((all) => all.map((t) => (t.id === id ? { ...t, ...p } : t))); };
    try { finish({ answer: (await api.ask(dataset.id, scope, text, signal)).answer }); } catch (err) { finish({ error: errorText(err) }); }
  };

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,460px),1fr))] items-start gap-5">
      <section className="card">
        <h2>{t('Data summary', 'Σύνοψη δεδομένων')}</h2>
        <button type="button" className="btn btn-primary" disabled={insights.busy} onClick={load}>{insights.busy ? t('The AI is working…', 'Το AI αναλύει…') : insights.data ? t('New summary', 'Νέα σύνοψη') : t('Create summary', 'Δημιουργία σύνοψης')}</button>
        <div aria-live="polite">
          {insights.busy && <Waiting>{t('This can take up to 30 seconds.', 'Μπορεί να πάρει έως 30 δευτερόλεπτα.')}</Waiting>}
          {insights.error && <Notice kind="error">{insights.error}</Notice>}
          {insights.stale && <Notice>{t('The filters have changed since this summary.', 'Τα φίλτρα άλλαξαν μετά από αυτή τη σύνοψη.')}</Notice>}
          {insights.data && <><p className="break-words whitespace-pre-wrap">{insights.data.summary}</p><ul className="mt-2 list-disc pl-5">{insights.data.highlights.map((h, i) => <li key={i}>{h}</li>)}</ul></>}
        </div>
      </section>
      <section className="card">
        <h2>{t('Ask your data', 'Ρώτησε τα δεδομένα')}</h2>
        <div className="flex max-h-105 flex-col gap-4 overflow-y-auto" aria-live="polite">
          {!turns.length && <p className="empty">{t('For example: “Which category has the highest revenue?”', 'Για παράδειγμα: «Ποια κατηγορία έχει τα μεγαλύτερα έσοδα;»')}</p>}
          {turns.map((turn) => (
            <div key={turn.id}><p className="font-semibold">{turn.question}</p>
              {turn.error ? <Notice kind="error">{turn.error}</Notice> : turn.answer === undefined ? <Waiting>{t('The AI is thinking. This can take up to 30 seconds.', 'Το AI σκέφτεται. Μπορεί να πάρει έως 30 δευτερόλεπτα.')}</Waiting> : <p className="break-words whitespace-pre-wrap">{turn.answer}</p>}</div>
          ))}
        </div>
        <form className="flex flex-wrap gap-2" onSubmit={ask}>
          <input className="flex-1 basis-50" autoFocus={!!incoming} aria-label={t('Question', 'Ερώτηση')} placeholder={t('Type a question', 'Γράψε μια ερώτηση')} maxLength={500} value={question} onChange={(e) => setQuestion(e.target.value)} />
          <button className="btn btn-primary" disabled={waiting || !question.trim()}>{t('Ask', 'Ερώτηση')}</button>
        </form>
      </section>
    </div>
  );
}

export function Assistant() {
  const status = useQuery((s) => api.aiStatus(s), []);
  return (
    <>
      <PageHead icon="bot" tone="violet" title={t('AI assistant', 'AI βοηθός')}>{t('The AI can make mistakes. Check the numbers in Analytics.', 'Το AI μπορεί να κάνει λάθη. Έλεγξε τους αριθμούς στα Analytics.')}</PageHead>
      <Loadable query={status}>
        {(s) => (s.enabled ? <Tools /> : <Notice>{t('The AI is off because no key is set in the backend. All other pages work as usual.', 'Το AI δεν είναι ενεργό, γιατί δεν έχει οριστεί κλειδί στο backend. Οι υπόλοιπες σελίδες λειτουργούν κανονικά.')}</Notice>)}
      </Loadable>
    </>
  );
}
