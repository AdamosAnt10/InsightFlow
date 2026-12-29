import type { Agg, ColumnType, Dataset, KpiConfig, Scope, ValueFormat } from '../services/types';
import { formatShort, formatSignedNumber, formatSignedPercent, plain } from './format';
import { addMonths, monthScope, rowMeasure } from './home';
import { t } from './i18n';

/** Δύο στήλες που μετρούν το ίδιο πράγμα: a στο πρώτο dataset, b στο δεύτερο. */
export interface Pair { a: string; b: string; type: ColumnType }

const loose = (name: string) => plain(name).replace(/[\s\p{Pd}_]+/gu, '').replace(/ς/g, 'σ');

/** Ίδιος τύπος και ίδιο όνομα. Κάθε στήλη χρησιμοποιείται μία φορά, και το ακριβές όνομα έχει προτεραιότητα. */
export function autoPairs(a: Dataset, b: Dataset): Pair[] {
  const pairs: Pair[] = [];
  const dates = [a.config.date_column, b.config.date_column];
  if (dates[0] && dates[1]) pairs.push({ a: dates[0], b: dates[1], type: 'date' });
  for (const same of [(x: string, y: string) => x === y, (x: string, y: string) => loose(x) === loose(y)]) {
    for (const c of a.columns) {
      if (pairs.some((p) => p.a === c.name)) continue;
      const other = b.columns.find((d) => d.type === c.type && same(c.name, d.name) && !pairs.some((p) => p.b === d.name));
      if (other) pairs.push({ a: c.name, b: other.name, type: c.type });
    }
  }
  const order = new Map(a.columns.map((c, i) => [c.name, i]));
  return pairs.sort((x, y) => order.get(x.a)! - order.get(y.a)!);
}
export const flip = (pairs: Pair[]): Pair[] => pairs.map((p) => ({ a: p.b, b: p.a, type: p.type }));
/** b = '' αφαιρεί το ταίριασμα. Αν η στήλη b ήταν αλλού, φεύγει από εκεί. */
export const setPair = (pairs: Pair[], a: string, b: string, type: ColumnType) =>
  [...pairs.filter((p) => p.a !== a && p.b !== b), ...(b ? [{ a, b, type }] : [])];

/** Το ενεργό dataset και αυτό με τις περισσότερες κοινές στήλες, το παλιότερο πρώτο. */
export function defaultPick(datasets: Dataset[], active: Dataset): [string, string] {
  const others = datasets.filter((d) => d.id !== active.id).map((d) => ({ d, n: autoPairs(active, d).length }));
  const best = others.reduce((x, y) => (y.n > x.n ? y : x)).d;
  const [first, second] = active.created_at < best.created_at ? [active, best] : [best, active];
  return [String(first.id), String(second.id)];
}

/** Μοναδικό όνομα για κάθε dataset: δύο αρχεία μπορεί να λέγονται ίδια. Το παλιότερο παίρνει το (1). */
export function uniqueNames(datasets: Dataset[]) {
  const names = datasets.map((d) => d.name);
  const used = new Set(names.filter((n) => names.indexOf(n) === names.lastIndexOf(n)));
  const out = new Map<string, string>();
  for (const d of [...datasets].sort((x, y) => x.created_at.localeCompare(y.created_at))) {
    let name = d.name;
    if (names.indexOf(name) !== names.lastIndexOf(name)) {
      let n = 1;
      while (used.has(name = `${d.name} (${n})`)) n++;
      used.add(name);
    }
    out.set(String(d.id), name);
  }
  return out;
}

/** Ένα νούμερο που υπάρχει και στα δύο αρχεία. a και b null = όλες οι γραμμές. */
export interface SharedMeasure { key: string; label: string; agg: Agg; format: ValueFormat; a: string | null; b: string | null }

/** cards: τα KPI των δύο αρχείων και το πλήθος γραμμών. all: μαζί με σύνολο και μέσο όρο κάθε αριθμητικής στήλης. */
export function sharedMeasures(a: Dataset, b: Dataset, pairs: Pair[]) {
  // Το κλειδί δεν αλλάζει με την αντιστροφή, ώστε να μένει και η επιλογή του χρήστη.
  const keyOf = (agg: Agg, p: Pair | null) => `${agg}:${p ? JSON.stringify(String(a.id) < String(b.id) ? [p.a, p.b] : [p.b, p.a]) : ''}`;
  const formatOf = (p: Pair): ValueFormat => {
    const own = (d: Dataset, column: string) => d.config.kpis.filter((k) => k.agg !== 'count' && k.column === column).map((k) => k.format);
    return [...own(a, p.a), ...own(b, p.b)].find((f) => f !== 'number') ?? 'number';
  };
  const list = new Map<string, SharedMeasure>();
  const put = (agg: Agg, p: Pair | null, label: string) => {
    const key = keyOf(agg, p);
    if (!list.has(key)) list.set(key, { key, label, agg, format: p && agg !== 'count' ? formatOf(p) : 'number', a: p?.a ?? null, b: p?.b ?? null });
  };
  const fromKpis = (kpis: KpiConfig[], side: 'a' | 'b') => {
    for (const k of kpis) {
      if (k.column === null) { put('count', null, k.label); continue; }
      const p = pairs.find((x) => x[side] === k.column);
      if (p) put(k.agg, p, k.label);
    }
  };
  fromKpis(a.config.kpis, 'a');
  fromKpis(b.config.kpis, 'b');
  put('count', null, rowMeasure(a).label);
  const cards = [...list.values()];
  for (const p of pairs) {
    if (p.type !== 'number') continue;
    if (formatOf(p) !== 'percent') put('sum', p, t(`Total: ${p.a}`, `Σύνολο: ${p.a}`));
    put('avg', p, t(`Average: ${p.a}`, `Μέσος όρος: ${p.a}`));
  }
  return { cards, all: [...list.values()] };
}

/** Οι κοινοί μήνες, σε ημερομηνίες του πρώτου αρχείου. years: πόσα έτη μετά βρίσκεται ο αντίστοιχος μήνας του δεύτερου. */
export interface Alignment { months: string[]; years: number }

/** Δέχεται ολόκληρους μήνες, τον πιο πρόσφατο πρώτο. Χωρίς επικάλυψη δοκιμάζει το κοντινότερο έτος που ταιριάζει. */
export function alignMonths(a: string[], b: string[]): Alignment {
  const has = new Set(b);
  const shared = (years: number) => a.filter((m) => has.has(addMonths(m, 12 * years)));
  const yearsOf = (months: string[]) => [...new Set(months.map((m) => Number(m.slice(0, 4))))];
  const shifts = new Set(yearsOf(a).flatMap((x) => yearsOf(b).map((y) => y - x)));
  for (const years of [0, ...[...shifts].filter((n) => n).sort((x, y) => Math.abs(x) - Math.abs(y))]) {
    const months = shared(years);
    if (!months.length) continue;
    // Η περίοδος στέλνεται ως «από - έως», άρα κρατάμε μόνο τους συνεχόμενους πιο πρόσφατους μήνες.
    const gap = months.findIndex((m, i) => m !== addMonths(months[0], -i));
    return { months: (gap < 0 ? months : months.slice(0, gap)).reverse(), years };
  }
  return { months: [], years: 0 };
}
export const monthsScope = (months: string[], years = 0): Scope => ({
  ...monthScope(addMonths(months[0], 12 * years)), to: monthScope(addMonths(months[months.length - 1], 12 * years)).to,
});

/** Πόσο άλλαξε το δεύτερο ως προς το πρώτο. Χωρίς ποσοστό όταν η βάση δεν είναι θετική ή η νέα τιμή είναι αρνητική. */
export function changeText(from: number | null, to: number | null, format: ValueFormat) {
  if (from === null || to === null) return t('Cannot be compared', 'Δεν συγκρίνεται');
  const diff = to - from;
  if (diff === 0) return `= ${t('No change', 'Καμία αλλαγή')}`;
  const arrow = diff > 0 ? '▲' : '▼';
  const small = (v: number) => Math.abs(v) < 0.05;
  if (format === 'percent') {
    const points = diff * 100;
    return `${arrow} ${small(points) ? `<${formatShort(0.1, 'number')}` : formatSignedNumber(points)} ${t('percentage points', 'ποσοστιαίες μονάδες')}`;
  }
  if (from <= 0 || to < 0) return `${arrow} ${diff > 0 ? '+' : ''}${formatShort(diff, format, 1e7)}`;
  return `${arrow} ${small((diff / from) * 100) ? `<${formatShort(0.001, 'percent')}` : formatSignedPercent(diff / from)}`;
}
