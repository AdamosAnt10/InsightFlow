import { useState } from 'react';
import { api } from '../services/client';
import type { Estimate, EstimateModel, Scope } from '../services/types';
import { errorText, formatNumber, formatValue, numericColumns } from '../lib/format';
import { useDataset } from '../lib/workspace';
import { asOptions, Notice, Select } from './ui';

const percent = (share: number) => `${Math.round(share * 100)}%`;
/** «1.500» και «1.500,5» όπως γράφονται στα ελληνικά, αλλά και «1.5». */
const number = (text: string) => {
  const t = text.trim();
  return Number(t.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
};

/** Τα στοιχεία που συμπληρώνει ο χρήστης και η εκτίμηση για αυτά. */
function Form({ model, scope, columns, show }: { model: EstimateModel; scope: Scope; columns: string[]; show: (v: number) => string }) {
  const { dataset } = useDataset();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(model.features.map((f) => [
    f.name, f.type === 'number' ? formatNumber(f.typical) : f.typical])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Estimate | null>(null);
  const change = (name: string, value: string) => { setValues({ ...values, [name]: value }); setResult(null); };

  const submit = async () => {
    const wrong = model.features.find((f) => f.type === 'number' && !Number.isFinite(number(values[f.name])));
    if (wrong) return setError(`Η στήλη «${wrong.name}» χρειάζεται αριθμό.`);
    setBusy(true); setError(null);
    try {
      setResult(await api.estimate(dataset.id, scope, model.target, columns, Object.fromEntries(model.features.map((f) => {
        const text = values[f.name];
        return [f.name, text === '' ? null : f.type === 'number' ? number(text) : text];
      }))));
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };

  return (
    <section className="card">
      <h2>Δοκίμασε με δικές σου τιμές</h2>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="filter-row items-start">
          {model.features.map((f, i) => (f.type === 'number' ? (
            <div className="field" key={f.name}><label htmlFor={`estimate-${i}`}>{f.name}</label>
              <input id={`estimate-${i}`} inputMode="decimal" className="w-40" value={values[f.name]} onChange={(e) => change(f.name, e.target.value)} />
              <span className="hint">{formatNumber(f.min)} έως {formatNumber(f.max)}</span></div>
          ) : (
            <Select key={f.name} label={f.name} value={values[f.name]} onChange={(v) => change(f.name, v)} options={[...asOptions(f.options), { value: '', label: 'Δεν ξέρω' }]} />
          )))}
        </div>
        <button className="btn btn-primary self-start" disabled={busy}>{busy ? 'Υπολογίζεται…' : 'Εκτίμηση'}</button>
      </form>
      {error && <Notice kind="error">{error}</Notice>}
      <div aria-live="polite">{result && (
        <div className="flex flex-col gap-1.5 rounded-xl bg-accent-wash p-4">
          <span className="text-[.92rem]">Εκτίμηση: {model.target}</span>
          <strong className="text-[1.8rem]/tight font-semibold break-words">{show(result.value)}</strong>
          <span className="hint">Πιθανό εύρος: {show(result.low)} έως {show(result.high)}. Στις δοκιμές, 8 στις 10 φορές η πραγματική τιμή ήταν μέσα σε τόση απόσταση.</span>
          {result.outside.length > 0 && <span className="hint">Προσοχή: {result.outside.join(', ')} εκτός των τιμών του αρχείου, άρα η εκτίμηση είναι λιγότερο αξιόπιστη.</span>}
        </div>
      )}</div>
    </section>
  );
}

export function EstimateTab() {
  const { dataset, scope } = useDataset();
  const targets = numericColumns(dataset);
  const [target, setTarget] = useState(targets[0] ?? '');
  const others = dataset.columns.filter((c) => c.type !== 'date' && c.name !== target).map((c) => c.name);
  // null: διαλέγει ο server, που αφήνει έξω κωδικούς και στήλες με πολλά κείμενα.
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trained, setTrained] = useState<{ model: EstimateModel; scope: Scope; columns: string[] } | null>(null);
  if (!target || !others.length) return <Notice>Χρειάζεται μία αριθμητική στήλη και τουλάχιστον άλλη μία στήλη, εκτός από ημερομηνίες.</Notice>;

  const train = async () => {
    setBusy(true); setError(null); setTrained(null);
    try {
      const model = await api.estimateModel(dataset.id, scope, target, chosen);
      const columns = model.features.map((f) => f.name);
      setChosen(columns);
      setTrained({ model, scope, columns });
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const format = dataset.config.kpis.find((k) => k.column === target)?.format ?? 'number';
  const show = (v: number) => formatValue(v, format);
  const current = trained?.scope === scope ? trained : null;
  const model = current?.model;
  const gain = model && model.metrics.baseline_mae > 0 ? 1 - model.metrics.mae / model.metrics.baseline_mae : 0;
  const ranked = model ? [...model.features].sort((a, b) => b.importance - a.importance) : [];

  return (
    <>
      <section className="card">
        <h2>Εκτίμηση τιμής</h2>
        <p className="text-muted">Μαθαίνει από τις γραμμές σου πώς μια στήλη εξαρτάται από τις άλλες. Δεν χρειάζεται ημερομηνίες.</p>
        <div className="filter-row">
          <Select label="Τι να εκτιμήσει" value={target} disabled={busy} onChange={(v) => { setTarget(v); setChosen(null); setTrained(null); }} options={asOptions(targets)} />
          <fieldset className="checks" disabled={busy}><legend>Από ποιες στήλες</legend>
            {others.map((n) => (
              <label key={n}><input type="checkbox" checked={(chosen ?? others).includes(n)} onChange={(e) => {
                const now = chosen ?? others;
                setChosen(e.target.checked ? [...now, n] : now.filter((c) => c !== n)); setTrained(null);
              }} />{n}</label>
            ))}
          </fieldset>
        </div>
        <button type="button" className="btn btn-primary self-start" disabled={busy || chosen?.length === 0} onClick={train}>{busy ? 'Μαθαίνει από τα δεδομένα…' : 'Εκπαίδευση'}</button>
        <p className="hint">Βγάλε όσες στήλες δεν θα ξέρεις τη στιγμή που χρειάζεσαι την εκτίμηση.</p>
        {error && <Notice kind="error">{error}</Notice>}
      </section>
      {current && model && (
        <>
          <section className="card">
            <h2>Πόσο καλά τα πάει</h2>
            {gain < 0.1
              ? <Notice>Αυτές οι στήλες δεν βοηθούν σχεδόν καθόλου στην εκτίμηση για «{model.target}». Μη βασιστείς στα αποτελέσματα.</Notice>
              : <p>Πέφτει έξω κατά μέσο όρο <strong>{show(model.metrics.mae)}</strong>. Αν έλεγε πάντα τον μέσο όρο, θα έπεφτε έξω {show(model.metrics.baseline_mae)}.</p>}
            <p className="hint">Μετρήθηκε σε γραμμές που δεν είχε δει, από σύνολο {formatNumber(model.rows)}.{model.skipped.length > 0 && ` Δεν χρησιμοποιήθηκαν: ${model.skipped.join(', ')}.`}</p>
            {gain >= 0.1 && (
              <>
                <h3 className="font-semibold">Τι επηρεάζει το αποτέλεσμα</h3>
                <ul className="flex flex-col gap-2">{ranked.map((f) => (
                  <li key={f.name} className="grid grid-cols-[minmax(0,10rem)_1fr_3rem] items-center gap-3">
                    <span className="break-words">{f.name}</span>
                    <span className="h-2 rounded bg-line"><i className="block h-full rounded bg-series" style={{ width: percent(f.importance) }} /></span>
                    <span className="text-right">{percent(f.importance)}</span>
                  </li>
                ))}</ul>
                {ranked.length > 1 && ranked[0].importance > 0.75 && <p className="hint">Η στήλη «{ranked[0].name}» καθορίζει σχεδόν μόνη της το αποτέλεσμα. Αν δεν την ξέρεις από πριν, βγάλ’ την και ξαναδοκίμασε.</p>}
              </>
            )}
          </section>
          <Form key={current.columns.join('\n') + model.target} model={model} scope={scope} columns={current.columns} show={show} />
        </>
      )}
    </>
  );
}
