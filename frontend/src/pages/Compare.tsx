import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CompareCards, CompareChart } from '../components/CompareResults';
import { FileFacts, MatchEditor } from '../components/CompareSetup';
import { Icon, IconTile } from '../components/Icon';
import { Notice, PageHead, Select } from '../components/ui';
import { alignMonths, autoPairs, defaultPick, flip, monthsScope, sharedMeasures, uniqueNames, type Pair } from '../lib/compare';
import { formatDateTime, formatLabel, formatNumber } from '../lib/format';
import { homeMonths } from '../lib/home';
import { t } from '../lib/i18n';
import { useQuery } from '../lib/useQuery';
import { EMPTY_SCOPE, useWorkspace } from '../lib/workspace';
import type { Dataset } from '../services/types';

const idsOf = (a: Dataset, b: Dataset) => JSON.stringify([a.id, b.id]);
const monthRange = (months: string[], years = 0) => {
  const show = (m: string) => formatLabel(`${Number(m.slice(0, 4)) + years}${m.slice(4)}`, true);
  return months.length > 1 ? `${show(months[0])} – ${show(months[months.length - 1])}` : show(months[0]);
};

function Comparison({ a, b, names, pairs, onPairs }: { a: Dataset; b: Dataset; names: [string, string]; pairs: Pair[]; onPairs: (p: Pair[]) => void }) {
  const [sameMonths, setSameMonths] = useState(true);
  // Με σταθερή σειρά, ώστε η αντιστροφή να μη ζητά τα ίδια ξανά.
  const both = [a, b].sort((x, y) => String(x.id).localeCompare(String(y.id)));
  const periods = useQuery(async (s) => new Map(await Promise.all(both.map(async (d) =>
    [d.id, d.config.date_column ? await homeMonths(d, s) : null] as const))), both.map((d) => d.id));

  const usable = pairs.some((p) => p.type !== 'date');
  const measures = useMemo(() => sharedMeasures(a, b, pairs), [a, b, pairs]);
  const [pa, pb] = [periods.data?.get(a.id), periods.data?.get(b.id)];
  const ready = !!periods.data?.has(a.id) && periods.data.has(b.id);
  const monthly = !!pa?.regular && !!pb?.regular;
  const aligned = useMemo(() => (monthly ? alignMonths(pa.months, pb.months) : { months: [], years: 0 }), [monthly, pa, pb]);
  const hasShared = aligned.months.length > 0;
  const limited = hasShared && sameMonths;
  const scopes = useMemo(() => (limited ? [monthsScope(aligned.months), monthsScope(aligned.months, aligned.years)] as const : [EMPTY_SCOPE, EMPTY_SCOPE] as const), [limited, aligned]);

  return (
    <>
      <MatchEditor a={a} b={b} names={names} pairs={pairs} onPairs={onPairs} usable={usable} />
      {!usable && <Notice>{t('No number or category column matches, so only the general facts are shown. You can match columns by hand above.', 'Δεν ταιριάζει καμία στήλη αριθμού ή κατηγορίας, γι\' αυτό φαίνονται μόνο τα γενικά στοιχεία. Μπορείς να ταιριάξεις στήλες με το χέρι πιο πάνω.')}</Notice>}
      {periods.error && <Notice kind="error" onRetry={periods.reload}>{periods.error}</Notice>}
      {usable && !ready && !periods.error && <div className="loading" role="status">{t('Loading…', 'Φόρτωση…')}</div>}
      {usable && ready && (
        <>
          {hasShared && (
            <section className="card gap-2" aria-label={t('Period', 'Περίοδος')}>
              <div className="checks"><label><input type="checkbox" className="size-4 shrink-0" checked={sameMonths} onChange={(e) => setSameMonths(e.target.checked)} />{t('Compare only the full months both files have', 'Σύγκριση μόνο στους ολόκληρους μήνες που έχουν και τα δύο')}</label></div>
              <p className="hint">{limited
                ? aligned.years ? t(`${monthRange(aligned.months)} is compared with ${monthRange(aligned.months, aligned.years)}.`, `Συγκρίνεται: ${monthRange(aligned.months)} με ${monthRange(aligned.months, aligned.years)}.`)
                  : t(`Months compared: ${monthRange(aligned.months)}.`, `Μήνες που συγκρίνονται: ${monthRange(aligned.months)}.`)
                : t('All data is used, so the files may cover different periods.', 'Χρησιμοποιούνται όλα τα δεδομένα, άρα τα αρχεία μπορεί να καλύπτουν διαφορετικές περιόδους.')}</p>
              {aligned.years !== 0 && <p className="hint">{t('The files have no full month in common, so each month is placed next to the same month of another year.', 'Τα αρχεία δεν έχουν κοινό ολόκληρο μήνα, γι\' αυτό κάθε μήνας μπαίνει δίπλα στον ίδιο μήνα άλλου έτους.')}</p>}
            </section>
          )}
          {monthly && !hasShared && <Notice>{t('The files cover different periods with no full months to match, so all data is compared.', 'Τα αρχεία καλύπτουν διαφορετικές περιόδους χωρίς ολόκληρους μήνες που ταιριάζουν, γι\' αυτό συγκρίνονται όλα τα δεδομένα.')}</Notice>}
          {!monthly && (pa || pb) && <Notice>{t('Both files need a date column with consecutive months to be matched by month, so all data is compared. The periods may differ.', 'Για ταίριασμα ανά μήνα χρειάζονται και τα δύο αρχεία στήλη ημερομηνίας με συνεχόμενους μήνες, γι\' αυτό συγκρίνονται όλα τα δεδομένα. Οι περίοδοι μπορεί να διαφέρουν.')}</Notice>}
          <CompareCards a={a} b={b} names={names} measures={measures.cards} scopes={scopes} />
          {(monthly || pairs.some((p) => p.type === 'category')) && <CompareChart a={a} b={b} names={names} measures={measures.all} pairs={pairs} scopes={scopes} monthly={monthly} years={aligned.years} undated={limited ? [0, 0] : [pa?.undated ?? 0, pb?.undated ?? 0]} />}
        </>
      )}
      <section className="card">
        <h2>{t('About the files', 'Στοιχεία αρχείων')}</h2>
        {/* Το key κρατά όσα φόρτωσαν όταν αλλάζει η σειρά: το summary είναι αργό σε μεγάλα αρχεία. */}
        <div className="grid gap-6 md:grid-cols-2">
          {[a, b].map((d, i) => (
            <FileFacts key={d.id} dataset={d} name={names[i]} color={`var(--s${i + 1})`} period={ready ? periods.data!.get(d.id) ?? null : undefined}
              alone={d.columns.map((c) => c.name).filter((c) => !pairs.some((p) => (i ? p.b : p.a) === c))} />
          ))}
        </div>
      </section>
    </>
  );
}

export function Compare() {
  const { datasets, dataset, loading, error, reload } = useWorkspace();
  const [pick, setPick] = useState<[string, string] | null>(null);
  const [match, setMatch] = useState<{ ids: string; pairs: Pair[] } | null>(null);
  const names = useMemo(() => uniqueNames(datasets), [datasets]);
  const [first, second] = useMemo(() => pick ?? (dataset && datasets.length > 1 ? defaultPick(datasets, dataset) : ['', '']), [pick, datasets, dataset]);
  const a = datasets.find((d) => String(d.id) === first);
  const b = datasets.find((d) => String(d.id) === second);
  const pairs = useMemo(() => (!a || !b ? [] : match?.ids === idsOf(a, b) ? match.pairs : autoPairs(a, b)), [a, b, match]);

  const head = <PageHead icon="compare" tone="orange" title={t('Compare', 'Σύγκριση')}>{t('See what changed between two datasets.', 'Δες τι άλλαξε ανάμεσα σε δύο datasets.')}</PageHead>;
  if (error) return <>{head}<Notice kind="error" onRetry={reload}>{error}</Notice></>;
  if (loading && !datasets.length) return <>{head}<div className="loading" role="status">{t('Loading…', 'Φόρτωση…')}</div></>;
  if (!a || !b) return (
    <>{head}
      <div className="card items-center py-12 text-center">
        <IconTile name="compare" tone="orange" />
        <h2>{t('Two datasets are needed', 'Χρειάζονται δύο datasets')}</h2>
        <p className="text-muted">{t('Upload another file, such as the same report from last year.', 'Ανέβασε άλλο ένα αρχείο, π.χ. την ίδια αναφορά από πέρυσι.')}</p>
        <Link className="btn btn-primary self-center" to="/upload">{t('Upload file', 'Ανέβασμα αρχείου')}</Link>
      </div>
    </>
  );

  const options = datasets.map((d) => ({ value: String(d.id), label: names.get(String(d.id))! }));
  const swap = () => { setMatch({ ids: idsOf(b, a), pairs: flip(pairs) }); setPick([second, first]); };
  const side = (d: Dataset, i: number) => (
    <div className="min-w-0 border-l-4 pl-3 [&_select]:w-full" style={{ borderColor: `var(--s${i + 1})` }}>
      <Select label={i ? t('Second dataset', 'Δεύτερο dataset') : t('First dataset', 'Πρώτο dataset')} value={String(d.id)} options={options} onChange={(v) => setPick(i ? [first, v] : [v, second])} />
      <p className="hint mt-1">{t(`${formatNumber(d.rows)} rows, added ${formatDateTime(d.created_at)}`, `${formatNumber(d.rows)} γραμμές, προστέθηκε ${formatDateTime(d.created_at)}`)}</p>
    </div>
  );
  return (
    <>
      {head}
      <section className="card" aria-label={t('Datasets to compare', 'Datasets για σύγκριση')}>
        <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          {side(a, 0)}
          <button type="button" className="btn gap-2 self-center justify-self-center" onClick={swap}><Icon name="compare" />{t('Swap', 'Αντιστροφή')}</button>
          {side(b, 1)}
        </div>
      </section>
      {first === second ? <Notice>{t('You chose the same dataset twice. Choose a different one to compare.', 'Διάλεξες το ίδιο dataset δύο φορές. Διάλεξε ένα διαφορετικό για σύγκριση.')}</Notice>
        : <Comparison key={[first, second].sort().join('|')} a={a} b={b} names={[names.get(first)!, names.get(second)!]} pairs={pairs} onPairs={(p) => { setPick([first, second]); setMatch({ ids: idsOf(a, b), pairs: p }); }} />}
    </>
  );
}
