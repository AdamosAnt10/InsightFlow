import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { errorText, formatLabel, formatShort, formatSignedPercent } from '../lib/format';
import { addMonths, kpiChoices, kpiKey, monthScope } from '../lib/home';
import { t } from '../lib/i18n';
import { useQuery } from '../lib/useQuery';
import { EMPTY_SCOPE, useWorkspace } from '../lib/workspace';
import { api } from '../services/client';
import type { Dataset, Kpi } from '../services/types';
import { kpiStat } from './KpiCards';
import { Stats } from './Stats';
import { Loadable, Notice, Select } from './ui';

/** month = '' για όλα τα δεδομένα. Συγκρίνει ολόκληρους μήνες, αν υπάρχει και ο προηγούμενος. */
export function HomeCards({ dataset, month, months }: { dataset: Dataset; month: string; months: string[] }) {
  const before = month && months.includes(addMonths(month, -1)) ? addMonths(month, -1) : '';
  const q = useQuery(async (s) => {
    const [now, old] = await Promise.all([
      api.kpis(dataset.id, month ? monthScope(month) : EMPTY_SCOPE, s), before ? api.kpis(dataset.id, monthScope(before), s) : [] as Kpi[],
    ]);
    return now.map((k, i) => {
      const past = old[i]?.value;
      // Με αρνητική ή μηδενική βάση το ποσοστό δεν λέει κάτι.
      return { ...k, change: k.value !== null && k.value >= 0 && past && past > 0 ? (k.value - past) / past : null };
    });
  }, [dataset.id, dataset.config, month, before]);
  return (
    <Loadable query={q} height={120}>
      {(kpis) => (kpis.length ? (
        <Stats items={kpis.map((k, i) => ({
          ...kpiStat(dataset.config.kpis[i], k, i), value: formatShort(k.value, k.format),
          note: k.change === null ? undefined : `${k.change > 0 ? '▲' : k.change < 0 ? '▼' : '='} ${formatSignedPercent(k.change)} ${t('from', 'από')} ${formatLabel(before, true)}`,
        }))} />
      ) : <p className="empty">{t('No cards have been chosen. Press Edit to add some.', 'Δεν έχουν επιλεγεί κάρτες. Πάτα Επεξεργασία για να προσθέσεις.')}</p>)}
    </Loadable>
  );
}

const MAX = 8;
export function HomeEditor({ dataset, close }: { dataset: Dataset; close: () => void }) {
  const { upsert } = useWorkspace();
  const [choices] = useState(() => kpiChoices(dataset));
  const [on, setOn] = useState(() => choices.map((_, i) => i < dataset.config.kpis.length));
  const [main, setMain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picked = choices.filter((_, i) => on[i]);
  const numeric = picked.filter((k) => k.agg !== 'count');
  const mainKey = numeric.some((k) => kpiKey(k) === main) ? main : numeric[0] ? kpiKey(numeric[0]) : '';

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!picked.length) { setError(t('Choose at least one card.', 'Διάλεξε τουλάχιστον μία κάρτα.')); return; }
    if (picked.length > Math.max(MAX, dataset.config.kpis.length)) { setError(t(`Choose up to ${MAX} cards.`, `Διάλεξε έως ${MAX} κάρτες.`)); return; }
    setBusy(true); setError(null);
    // Τα γραφήματα δείχνουν το πρώτο KPI με αριθμητική στήλη, άρα το κύριο μπαίνει πρώτο.
    const first = numeric.find((k) => kpiKey(k) === mainKey);
    try {
      upsert(await api.updateDataset(dataset.id, { config: { ...dataset.config, kpis: first && first !== numeric[0] ? [first, ...picked.filter((k) => k !== first)] : picked } }));
      close();
    } catch (err) { setError(errorText(err)); setBusy(false); }
  };
  return (
    <form id="home-editor" className="card" onSubmit={save}>
      <fieldset className="checks"><legend className="mb-1">{t('Cards to show', 'Κάρτες που φαίνονται')}</legend>
        {choices.map((k, i) => (
          <label key={i}><input type="checkbox" checked={on[i]} onChange={(e) => { setError(null); setOn(on.map((v, j) => (j === i ? e.target.checked : v))); }} />{k.label}</label>
        ))}
      </fieldset>
      {numeric.length > 1 && <div className="filter-row"><Select label={t('Main number for the charts', 'Κύριο νούμερο για τα γραφήματα')} value={mainKey} onChange={setMain} options={numeric.map((k) => ({ value: kpiKey(k), label: k.label }))} /></div>}
      <p className="hint">{t('The same cards appear in Analytics and in new reports. Names and formats change in', 'Οι ίδιες κάρτες φαίνονται στο Analytics και στα νέα reports. Ονόματα και μορφή αλλάζουν στις')} <Link className="underline" to="/settings">{t('Settings', 'Ρυθμίσεις')}</Link>.</p>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="actions">
        <button className="btn btn-primary" disabled={busy}>{busy ? t('Saving…', 'Αποθηκεύεται…') : t('Save', 'Αποθήκευση')}</button>
        <button type="button" className="btn" onClick={close}>{t('Cancel', 'Άκυρο')}</button>
      </div>
    </form>
  );
}
