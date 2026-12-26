import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { asOptions, Loadable, Notice, PageHead, Select } from '../components/ui';
import { columnsAfter, defaultStep, describeStep, finalizeStep, METHOD_LABEL, OP_LABEL, OPERATOR_LABEL, operatorsFor, stepProblem } from '../lib/cleaning';
import { errorText, formatDateTime, formatNumber, TYPE_LABEL } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { useDataset, useWorkspace } from '../lib/workspace';
import { api } from '../services/client';
import type { CleanResult, CleanStep, CleanTotals, Column, ColumnType, Operator } from '../services/types';
import { t } from '../lib/i18n';

const entries = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));

function StepEditor({ step, columns, onChange }: { step: CleanStep; columns: Column[]; onChange: (s: CleanStep) => void }) {
  if (step.op === 'drop_duplicates') return null;
  if (step.op === 'drop_missing') {
    const chosen = step.columns ?? [];
    return (
      <fieldset className="checks"><legend>{t('Columns to check (none selected = all)', 'Στήλες που ελέγχονται (καμία επιλογή = όλες)')}</legend>
        {columns.map((c) => (
          <label key={c.name}><input type="checkbox" checked={chosen.includes(c.name)} onChange={(e) => {
            const next = e.target.checked ? [...chosen, c.name] : chosen.filter((x) => x !== c.name);
            onChange(next.length ? { op: step.op, columns: next } : { op: step.op });
          }} />{c.name}</label>
        ))}
      </fieldset>
    );
  }
  const type = columns.find((c) => c.name === step.column)?.type;
  // Αν ένα προηγούμενο βήμα αφαίρεσε τη στήλη, μένει στη λίστα ώστε να φαίνεται τι χάλασε.
  const names = columns.map((c) => c.name);
  const options = asOptions(names.includes(step.column) ? names : [step.column, ...names]);
  const setColumn = (column: string) => {
    const next = columns.find((c) => c.name === column)?.type;
    if (step.op === 'fill_missing') onChange({ ...step, column, method: next === 'number' ? step.method : 'mode' });
    else if (step.op === 'filter_rows') onChange({ ...step, column, operator: operatorsFor(next).includes(step.operator) ? step.operator : 'eq', value: '' });
    else onChange({ ...step, column });
  };
  return (
    <div className="filter-row">
      <Select label={t('Column', 'Στήλη')} value={step.column} onChange={setColumn} options={options} />
      {step.op === 'fill_missing' && <Select label={t('With', 'Με')} value={step.method} onChange={(v) => onChange({ ...step, method: v as typeof step.method })} options={entries(METHOD_LABEL).filter((o) => type === 'number' || o.value === 'mode')} />}
      {step.op === 'rename_column' && <div className="field"><label>{t('New name', 'Νέο όνομα')}<input value={step.new_name} onChange={(e) => onChange({ ...step, new_name: e.target.value })} /></label></div>}
      {step.op === 'change_type' && <Select label={t('New type', 'Νέος τύπος')} value={step.type} onChange={(v) => onChange({ ...step, type: v as ColumnType })} options={entries(TYPE_LABEL)} />}
      {step.op === 'filter_rows' && (
        <>
          <Select label={t('Condition', 'Συνθήκη')} value={step.operator} onChange={(v) => onChange({ ...step, operator: v as Operator })} options={operatorsFor(type).map((o) => ({ value: o, label: OPERATOR_LABEL[o] }))} />
          <div className="field"><label>{t('Value', 'Τιμή')}<input type={type === 'number' ? 'number' : type === 'date' ? 'date' : 'text'} step="any" value={step.value} onChange={(e) => onChange({ ...step, value: e.target.value })} /></label></div>
        </>
      )}
    </div>
  );
}

const Compare = ({ before, after }: { before: CleanTotals; after: CleanTotals }) => (
  <div className="table-wrap"><table>
    <thead><tr><th></th><th className="num">{t('Before', 'Πριν')}</th><th className="num">{t('After', 'Μετά')}</th></tr></thead>
    <tbody>{([['rows', t('Rows', 'Γραμμές')], ['columns', t('Columns', 'Στήλες')], ['missing', t('Missing values', 'Κενές τιμές')], ['duplicates', t('Duplicate rows', 'Διπλές γραμμές')]] as const).map(([k, label]) => (
      <tr key={k}><td>{label}</td><td className="num">{formatNumber(before[k])}</td><td className="num">{formatNumber(after[k])}</td></tr>
    ))}</tbody>
  </table></div>
);

let nextId = 0;

export function Cleaning() {
  const { dataset } = useDataset();
  const { datasets, upsert, selectDataset } = useWorkspace();
  const navigate = useNavigate();
  const [drafts, setDrafts] = useState<{ id: number; step: CleanStep }[]>([]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CleanResult | null>(null);
  const history = useQuery((s) => api.cleaningHistory(dataset.id, s), [dataset.id, result]);

  const steps = drafts.map((d) => d.step);
  const before = drafts.map((_, i) => columnsAfter(dataset.columns, steps.slice(0, i)));
  const problems = steps.map((s, i) => stepProblem(s, before[i]));
  const open = (id: CleanResult['dataset']['id']) => { selectDataset(String(id)); navigate('/explorer'); };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null); setResult(null);
    try {
      const r = await api.clean(dataset.id, steps.map((s, i) => finalizeStep(s, before[i])), name.trim() || undefined);
      // Κρατά επιλεγμένο το αρχικό, για να μείνει στην οθόνη η σύγκριση πριν/μετά.
      selectDataset(String(dataset.id)); upsert(r.dataset);
      setResult(r); setDrafts([]); setName('');
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead icon="sparkles" tone="orange" title={t('Data cleaning', 'Καθαρισμός δεδομένων')}>{dataset.name}. {t('This creates a new dataset and leaves the original as it is.', 'Δημιουργείται νέο dataset, το αρχικό δεν αλλάζει.')}</PageHead>
      <form className="flex min-w-0 flex-col gap-5" onSubmit={submit}>
        {drafts.map((d, i) => (
          <section className="card" key={d.id}>
            <div className="flex items-start justify-between gap-3"><h2>{i + 1}. {OP_LABEL[d.step.op]}</h2>
              <button type="button" className="btn btn-small" aria-label={t(`Remove step ${i + 1}`, `Αφαίρεση βήματος ${i + 1}`)} onClick={() => setDrafts(drafts.filter((x) => x.id !== d.id))}>{t('Remove', 'Αφαίρεση')}</button></div>
            <StepEditor step={d.step} columns={before[i]} onChange={(step) => setDrafts(drafts.map((x) => (x.id === d.id ? { ...x, step } : x)))} />
            {problems[i] && <p className="hint">{problems[i]}</p>}
          </section>
        ))}
        <div className="filter-row">
          <Select label={t('Add a step', 'Προσθήκη βήματος')} value="" onChange={(v) => { if (v) { setResult(null); setDrafts([...drafts, { id: nextId++, step: defaultStep(v as CleanStep['op'], columnsAfter(dataset.columns, steps)) }]); } }}
            options={[{ value: '', label: t('Choose…', 'Διάλεξε…') }, ...entries(OP_LABEL)]} />
          {drafts.length > 0 && (
            <>
              <div className="field"><label htmlFor="clean-name">{t('New dataset name (optional)', 'Όνομα νέου dataset (προαιρετικό)')}</label><input id="clean-name" value={name} onChange={(e) => setName(e.target.value)} /></div>
              <button className="btn btn-primary" disabled={busy || problems.some(Boolean)}>{busy ? t('Cleaning…', 'Γίνεται καθαρισμός…') : t('Run', 'Εκτέλεση')}</button>
            </>
          )}
        </div>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      {result && (
        <section className="card">
          <Notice kind="ok">{t(`Created “${result.dataset.name}”.`, `Δημιουργήθηκε το «${result.dataset.name}».`)}</Notice>
          <Compare before={result.before} after={result.after} />
          <button type="button" className="btn btn-primary" onClick={() => open(result.dataset.id)}>{t('Open new dataset', 'Άνοιγμα νέου dataset')}</button>
        </section>
      )}
      <section className="card">
        <h2>{t('Cleaning history', 'Ιστορικό καθαρισμού')}</h2>
        <Loadable query={history} height={60}>
          {(items) => (items.length ? (
            <ul className="flex flex-col gap-4">{items.map((h) => (
              <li key={h.dataset_id}>
                <div className="flex items-start justify-between gap-3">
                  <strong>{h.name}{h.dataset_id === dataset.id && t(' (this version)', ' (αυτή η έκδοση)')}</strong>
                  {h.dataset_id !== dataset.id && datasets.some((d) => d.id === h.dataset_id) && <button type="button" className="btn btn-small" onClick={() => open(h.dataset_id)}>{t('Open', 'Άνοιγμα')}</button>}
                </div>
                <p className="hint">{formatDateTime(h.created_at)} · {formatNumber(h.before.rows)} → {formatNumber(h.after.rows)} {t('rows', 'γραμμές')} · {formatNumber(h.before.missing)} → {formatNumber(h.after.missing)} {t('missing', 'κενά')}</p>
                <ol className="mt-1.5 list-decimal pl-5.5">{h.steps.map((s, i) => <li key={i}>{describeStep(s)}</li>)}</ol>
              </li>
            ))}</ul>
          ) : <p className="empty">{t('No cleaning yet.', 'Δεν έχει γίνει ακόμα καθαρισμός.')}</p>)}
        </Loadable>
      </section>
    </>
  );
}
