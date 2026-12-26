import { useState, type FormEvent } from 'react';
import { api } from '../services/client';
import type { Agg, KpiConfig, ValueFormat } from '../services/types';
import { AGG_OPTIONS } from '../components/ChartPanel';
import { asOptions, Notice, PageHead, Select } from '../components/ui';
import { errorText } from '../lib/format';
import { useAuth } from '../lib/auth';
import { useDataset, useWorkspace } from '../lib/workspace';
import { t } from '../lib/i18n';

const FORMATS = [{ value: 'number', label: t('Number', 'Αριθμός') }, { value: 'currency', label: t('Amount in €', 'Ποσό σε €') }, { value: 'percent', label: t('Percent', 'Ποσοστό') }];
let nextId = 0;
const withId = (k: KpiConfig) => ({ ...k, id: nextId++ });

function KpiSettings() {
  const { dataset } = useDataset();
  const { upsert } = useWorkspace();
  const [dateColumn, setDateColumn] = useState(dataset.config.date_column ?? '');
  const [kpis, setKpis] = useState(() => dataset.config.kpis.map(withId));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const numbers = dataset.columns.filter((c) => c.type === 'number').map((c) => c.name);
  const dates = dataset.columns.filter((c) => c.type === 'date').map((c) => c.name);
  const aggs = numbers.length ? AGG_OPTIONS : AGG_OPTIONS.filter((o) => o.value === 'count');
  const patch = (id: number, p: Partial<KpiConfig>) => { setMessage(null); setKpis((all) => all.map((k) => (k.id === id ? { ...k, ...p } : k))); };
  const setAgg = (id: number, agg: Agg, column: string | null) =>
    // Τα sum/avg θέλουν αριθμητική στήλη, το count δέχεται και «όλες οι γραμμές».
    patch(id, { agg, column: agg === 'count' || (column && numbers.includes(column)) ? column : numbers[0] });

  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMessage(null);
    try {
      upsert(await api.updateDataset(dataset.id, {
        config: { date_column: dateColumn || null, kpis: kpis.map(({ id: _id, ...k }) => ({ ...k, label: k.label.trim() })) },
      }));
      setMessage({ kind: 'ok', text: t('Settings saved.', 'Οι ρυθμίσεις αποθηκεύτηκαν.') });
    } catch (err) { setMessage({ kind: 'error', text: errorText(err) }); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} className="flex min-w-0 flex-col gap-5">
      <h2>{t(`KPIs for “${dataset.name}”`, `KPI του «${dataset.name}»`)}</h2>
      <section className="card">
        <Select label={t('Date column', 'Στήλη ημερομηνίας')} value={dateColumn} onChange={setDateColumn} options={[{ value: '', label: t('None', 'Καμία') }, ...asOptions(dates)]} />
        <p className="hint">{t('Used for the period filters, the KPI comparison and the forecasts.', 'Χρησιμοποιείται στα φίλτρα περιόδου, στη σύγκριση των KPI και στις προβλέψεις.')}</p>
      </section>
      {kpis.map((k) => (
        <section className="card grid grid-cols-2 items-end md:grid-cols-[2fr_1fr_1fr_1fr_auto]" key={k.id}>
          <div className="field col-span-2 md:col-span-1"><label htmlFor={`l${k.id}`}>{t('Name', 'Όνομα')}</label><input id={`l${k.id}`} required value={k.label} onChange={(e) => patch(k.id, { label: e.target.value })} /></div>
          <Select label={t('Calculation', 'Υπολογισμός')} value={k.agg} onChange={(v) => setAgg(k.id, v as Agg, k.column)} options={aggs} />
          <Select label={t('Column', 'Στήλη')} value={k.column ?? ''} onChange={(v) => patch(k.id, { column: v || null })}
            options={k.agg === 'count' ? [{ value: '', label: t('All rows', 'Όλες οι γραμμές') }, ...asOptions(dataset.columns.map((c) => c.name))] : asOptions(numbers)} />
          <Select label={t('Format', 'Μορφή')} value={k.format} onChange={(v) => patch(k.id, { format: v as ValueFormat })} options={FORMATS} />
          <button type="button" className="btn self-end" aria-label={t(`Remove KPI ${k.label}`, `Αφαίρεση KPI ${k.label}`)} onClick={() => setKpis(kpis.filter((x) => x.id !== k.id))}>{t('Remove', 'Αφαίρεση')}</button>
        </section>
      ))}
      <p className="hint">{t('With the “Percent” format, the value 0.12 is shown as 12%.', 'Στη μορφή «Ποσοστό», η τιμή 0,12 εμφανίζεται ως 12%.')}</p>
      <div className="actions">
        <button type="button" className="btn" onClick={() => setKpis([...kpis, withId({ column: null, agg: 'count', label: '', format: 'number' })])}>{t('Add KPI', 'Προσθήκη KPI')}</button>
        <button className="btn btn-primary" disabled={busy}>{busy ? t('Saving…', 'Αποθηκεύεται…') : t('Save', 'Αποθήκευση')}</button>
      </div>
      {message && <Notice kind={message.kind}>{message.text}</Notice>}
    </form>
  );
}

type Message = { kind: 'ok' | 'error'; text: string } | null;

function Profile() {
  const { user, updateUser } = useAuth();
  const [name, setName] = useState(user?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMessage(null);
    try { updateUser(await api.updateMe(name.trim())); setMessage({ kind: 'ok', text: t('Profile saved.', 'Το προφίλ αποθηκεύτηκε.') }); }
    catch (err) { setMessage({ kind: 'error', text: errorText(err) }); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={save}>
      <h2>{t('Profile', 'Προφίλ')}</h2>
      <div className="field"><label htmlFor="p-name">{t('Name', 'Όνομα')}</label><input id="p-name" required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div className="field"><label htmlFor="p-email">Email</label><input id="p-email" value={user?.email ?? ''} disabled /></div>
      <button className="btn btn-primary" disabled={busy || !name.trim()}>{t('Save', 'Αποθήκευση')}</button>
      {message && <Notice kind={message.kind}>{message.text}</Notice>}
    </form>
  );
}

function Password() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const get = (k: string) => String(new FormData(form).get(k) ?? '');
    if (get('new') !== get('repeat')) return setMessage({ kind: 'error', text: t('The two new passwords do not match.', 'Οι δύο νέοι κωδικοί δεν είναι ίδιοι.') });
    setBusy(true); setMessage(null);
    try { await api.changePassword(get('current'), get('new')); form.reset(); setMessage({ kind: 'ok', text: t('Password changed.', 'Ο κωδικός άλλαξε.') }); }
    catch (err) { setMessage({ kind: 'error', text: errorText(err) }); } finally { setBusy(false); }
  };
  return (
    <form className="card" onSubmit={save}>
      <h2>{t('Change password', 'Αλλαγή κωδικού')}</h2>
      <div className="field"><label htmlFor="pw-c">{t('Current password', 'Τρέχων κωδικός')}</label><input id="pw-c" name="current" type="password" autoComplete="current-password" required /></div>
      <div className="field"><label htmlFor="pw-n">{t('New password (at least 8 characters)', 'Νέος κωδικός (τουλάχιστον 8 χαρακτήρες)')}</label><input id="pw-n" name="new" type="password" autoComplete="new-password" minLength={8} required /></div>
      <div className="field"><label htmlFor="pw-r">{t('Repeat new password', 'Επανάληψη νέου κωδικού')}</label><input id="pw-r" name="repeat" type="password" autoComplete="new-password" minLength={8} required /></div>
      <button className="btn btn-primary" disabled={busy}>{t('Change password', 'Αλλαγή κωδικού')}</button>
      {message && <Notice kind={message.kind}>{message.text}</Notice>}
    </form>
  );
}

export function Settings() {
  const { dataset } = useWorkspace();
  return (
    <>
      <PageHead icon="settings" title={t('Settings', 'Ρυθμίσεις')} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,460px),1fr))] items-start gap-5"><Profile /><Password /></div>
      {dataset && <KpiSettings key={dataset.id} />}
    </>
  );
}
