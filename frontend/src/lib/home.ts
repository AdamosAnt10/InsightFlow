import { api } from '../services/client';
import type { Agg, Dataset, KpiConfig, Scope, ValueFormat } from '../services/types';
import { t } from './i18n';
import { EMPTY_SCOPE } from './workspace';

/** Ό,τι δείχνουν τα γραφήματα της Αρχικής. */
export interface Measure { label: string; agg: Agg; y?: string; format: ValueFormat }

/** Το πλήθος γραμμών, με το όνομα που του έχει δώσει ο χρήστης (π.χ. «Παραγγελίες»). */
export const rowMeasure = (d: Dataset): Measure => ({
  label: d.config.kpis.find((k) => k.agg === 'count' && !k.column)?.label ?? t('Row count', 'Πλήθος γραμμών'), agg: 'count', format: 'number',
});
const isMain = (d: Dataset, k: KpiConfig) => k.agg !== 'count' && d.columns.some((c) => c.name === k.column && c.type === 'number');

/** Το πρώτο KPI του dataset που μετρά μια αριθμητική στήλη, αλλιώς το πλήθος γραμμών. */
export function mainMeasure(d: Dataset): Measure {
  const k = d.config.kpis.find((x) => isMain(d, x));
  return k ? { label: k.label, agg: k.agg, y: k.column!, format: k.format } : rowMeasure(d);
}

export const kpiKey = (k: KpiConfig) => `${k.agg}:${k.column ?? ''}`;
/** Όσες κάρτες έχουν νόημα για το αρχείο: πρώτα οι ορισμένες, μετά σύνολο και μέσος όρος κάθε αριθμητικής στήλης. */
export function kpiChoices(d: Dataset): KpiConfig[] {
  const own = d.config.kpis;
  const all: KpiConfig[] = [...own, { column: null, agg: 'count', label: t('Row count', 'Πλήθος γραμμών'), format: 'number' }];
  for (const { name, type } of d.columns) {
    if (type !== 'number') continue;
    const format = own.find((k) => k.column === name && k.agg !== 'count')?.format ?? 'number';
    // Ίδια ονόματα με του backend (labels.py), ώστε να μεταφράζονται όταν αλλάζει η γλώσσα.
    if (format !== 'percent') all.push({ column: name, agg: 'sum', label: t(`Total: ${name}`, `Σύνολο: ${name}`), format });
    all.push({ column: name, agg: 'avg', label: t(`Average: ${name}`, `Μέσος όρος: ${name}`), format });
  }
  return all.filter((k, i) => i < own.length || !all.slice(0, i).some((x) => kpiKey(x) === kpiKey(k)));
}

const pad = (n: number) => String(n).padStart(2, '0');
export function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(2000, m - 1 + n, 1));
  return `${String(d.getUTCFullYear() - 2000 + y).padStart(4, '0')}-${pad(d.getUTCMonth() + 1)}`;
}
const lengthOf = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const monthScope = (month: string): Scope => ({ ...EMPTY_SCOPE, from: `${month}-01`, to: `${month}-${pad(lengthOf(month))}` });

/** Οι ολόκληροι μήνες του αρχείου, ο πιο πρόσφατος πρώτος. */
export function fullMonths(days: string[]) {
  const months = [...new Set(days.map((d) => d.slice(0, 7)))];
  if (!months.length) return [];
  // Μία ημερομηνία ανά μήνα σημαίνει μηνιαία στοιχεία, άρα κανένας μήνας δεν είναι μισός.
  if (days.length > months.length) {
    const last = days[days.length - 1];
    if (Number(last.slice(8, 10)) < lengthOf(last.slice(0, 7)) - 3) months.pop();
    if (Number(days[0].slice(8, 10)) > 4) months.shift();
  }
  return months.reverse();
}
/** Ημερομηνίες όπως πρόσληψης ή κατασκευής έχουν κενά, και τότε ο τελευταίος μήνας δεν λέει κάτι για το σύνολο. */
export const isRegular = (months: string[]) => {
  const recent = months.slice(0, 12);
  return recent.length > 1 && recent.every((m, i) => m === addMonths(months[0], -i));
};

export async function homeMonths(d: Dataset, signal: AbortSignal) {
  const { labels, series } = await api.chart(d.id, EMPTY_SCOPE, { x: d.config.date_column!, agg: 'count', interval: 'day' }, signal);
  const days = labels.map((l) => l.slice(0, 10));
  const months = fullMonths(days);
  // Οι γραμμές χωρίς ημερομηνία λείπουν από κάθε γράφημα στον χρόνο.
  const undated = Math.max(0, d.rows - (series[0]?.values ?? []).reduce<number>((a, v) => a + (v ?? 0), 0));
  return { months, regular: isRegular(months), undated, first: days[0] as string | undefined, last: days[days.length - 1] as string | undefined };
}
