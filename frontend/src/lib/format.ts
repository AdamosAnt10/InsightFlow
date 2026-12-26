import { locale, t } from './i18n';
import type { ActivityKind, Agg, Cell, Column, Dataset, ValueFormat } from '../services/types';

const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
// Το contract δεν δίνει κωδικό νομίσματος, οπότε το "currency" εμφανίζεται σε ευρώ.
const eur = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const pct = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
const signedPct = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });

export const formatNumber = (v: number | null | undefined) => (v == null ? '–' : nf.format(v));
export const formatSignedPercent = (v: number) => signedPct.format(v);
export const formatValue = (v: number | null, f: ValueFormat) =>
  v === null ? '–' : f === 'currency' ? eur.format(v) : f === 'percent' ? pct.format(v) : nf.format(v);
export const formatTick = (v: number) => (Math.abs(v) >= 10000 ? compact.format(v) : nf.format(v));

/** "2026-03" ή "2026-03-01" -> μορφή με την ημέρα πρώτη, και στις δύο γλώσσες. Ό,τι άλλο μένει όπως είναι. */
export function formatLabel(label: string, monthly = false) {
  const m = /^(\d{4})-(\d\d)(?:-(\d\d))?/.exec(label);
  if (!m) return label;
  return monthly || !m[3] ? `${m[2]}/${m[1]}` : `${m[3]}/${m[2]}/${m[1]}`;
}
export function formatCell(v: Cell | undefined, type?: Column['type']) {
  if (v === null || v === undefined || v === '') return '–';
  if (type === 'date') return formatLabel(String(v));
  return typeof v === 'number' ? nf.format(v) : String(v);
}
export const formatDateTime = (s: string) => {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString(locale);
};

export const AGG_LABEL: Record<Agg, string> = { sum: t('Sum', 'Άθροισμα'), avg: t('Average', 'Μέσος όρος'), count: t('Count', 'Πλήθος') };
export const measureLabel = (agg: Agg, y?: string) => (agg === 'count' || !y ? t('Row count', 'Πλήθος γραμμών') : `${AGG_LABEL[agg]}: ${y}`);
export const TYPE_LABEL: Record<Column['type'], string> = { number: t('number', 'αριθμός'), date: t('date', 'ημερομηνία'), category: t('category', 'κατηγορία') };
/** Αριθμητικές στήλες, με αυτές των KPI πρώτες: είναι πιο χρήσιμες από στήλες όπως το order_id. */
export function numericColumns(d: Dataset) {
  const all = d.columns.filter((c) => c.type === 'number').map((c) => c.name);
  const first = d.config.kpis.map((k) => k.column).filter((c): c is string => !!c && all.includes(c));
  return [...new Set([...first, ...all])];
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : t('Something went wrong.', 'Κάτι πήγε στραβά.'));

/** Χωρίς τόνους και κεφαλαία, ώστε το «πωλησεις» να βρίσκει το «Πωλήσεις». */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const compactEur = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 });
export const formatCompact = (v: number, f: ValueFormat = 'number') => (f === 'currency' ? compactEur.format(v) : f === 'percent' ? pct.format(v) : compact.format(v));

const ago = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
/** «σήμερα», «χθες», «πριν από 3 ημέρες». Μετρά ημερολογιακές ημέρες. */
export function formatAgo(s: string) {
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) / 86400000;
  const days = day(d) - day(new Date());
  return days > -7 ? ago.format(days, 'day') : days > -31 ? ago.format(Math.round(days / 7), 'week') : formatDateTime(s);
}

export const ACTIVITY: Record<ActivityKind, string> = {
  upload: t('Uploaded', 'Ανέβηκε'), clean: t('Cleaned', 'Καθαρίστηκε'), analysis: t('Analysed', 'Αναλύθηκε'),
  report: t('Created a report for', 'Φτιάχτηκε report για'), delete: t('Deleted', 'Διαγράφηκε'),
};
