/**
 * Ψεύτικο backend μέσα στον browser, μόνο για `npm run dev:mock`.
 * Οι αριθμοί είναι φτιαγμένοι και οι λειτουργίες ML/AI απλές προσομοιώσεις.
 */
import type { Activity, Agg, Cell, ChartData, CleanHistoryItem, CleanStep, CleanTotals, Column, Dataset, DatasetConfig, ReportItem, Row } from './types';
import { t } from '../lib/i18n';

class Fail extends Error { constructor(public status: number, detail: string) { super(detail); } }

let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const DAY = 86400000;

function sampleRows(year = 2026): Row[] {
  const regions = [t('Attica', 'Αττική'), t('Thessaloniki', 'Θεσσαλονίκη'), t('Crete', 'Κρήτη'), t('Patras', 'Πάτρα')];
  const products = ['Laptop', t('Monitor', 'Οθόνη'), t('Keyboard', 'Πληκτρολόγιο'), t('Headphones', 'Ακουστικά'), t('Camera', 'Κάμερα')];
  const price = [890, 240, 55, 95, 130];
  const out: Row[] = [];
  const start = Date.UTC(year, 0, 1);
  for (let d = 0; d < 330; d++) {
    for (let n = 0; n < 3; n++) {
      const p = Math.floor(rand() * 5);
      const units = 1 + Math.floor(rand() * 9 * (1 + d / 400));
      const revenue = Math.round(units * price[p] * (0.9 + rand() * 0.2) * (rand() > 0.995 ? 9 : 1));
      out.push({
        order_id: out.length + 1, date: iso(new Date(start + d * DAY)), region: regions[Math.floor(rand() ** 1.5 * 4)],
        product: products[p], units, revenue, discount: Math.round(rand() * 20) / 100,
      });
    }
  }
  return out;
}

const table = new Map<string, { meta: Dataset; rows: Row[] }>();
const autoConfig = (columns: Dataset['columns']): DatasetConfig => ({
  date_column: columns.find((c) => c.type === 'date')?.name ?? null,
  kpis: [
    { column: null, agg: 'count', label: t('Row count', 'Πλήθος γραμμών'), format: 'number' },
    ...columns.filter((c) => c.type === 'number' && !/(^|_)id$/i.test(c.name)).slice(0, 3)
      .map((c) => ({ column: c.name, agg: 'sum' as const, label: t(`Total ${c.name}`, `Σύνολο ${c.name}`), format: 'number' as const })),
  ],
});
const activity: Activity[] = [];
const log = (kind: Activity['kind'], d: Dataset) => {
  activity.unshift({ id: activity.length + 1, kind, dataset_id: kind === 'delete' ? null : d.id, dataset_name: d.name, created_at: new Date().toISOString() });
};
const history: CleanHistoryItem[] = [];
let reports: ReportItem[] = [];
const user = { id: 1, name: t('Demo user', 'Demo χρήστης'), email: 'demo@example.com' };

function totals(rows: Row[], columns: Column[]): CleanTotals {
  return {
    rows: rows.length, columns: columns.length, missing: rows.reduce((a, r) => a + columns.filter((c) => r[c.name] === null).length, 0),
    duplicates: rows.length - new Set(rows.map((r) => JSON.stringify(columns.map((c) => r[c.name])))).size,
  };
}
const numbersOf = (rows: Row[], c: string) => rows.map((r) => r[c]).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
const median = (v: number[]) => (v.length ? (v[Math.floor((v.length - 1) / 2)] + v[Math.ceil((v.length - 1) / 2)]) / 2 : null);
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
const std = (v: number[]) => { const m = mean(v); return m === null || v.length < 2 ? null : Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)); };

function clean(rows: Row[], columns: Column[], steps: CleanStep[]) {
  let out = rows.map((r) => ({ ...r })); let cols = columns.map((c) => ({ ...c }));
  for (const s of steps) {
    if ('column' in s && !cols.some((c) => c.name === s.column)) throw new Fail(422, t(`There is no column “${s.column}”.`, `Δεν υπάρχει στήλη «${s.column}».`));
    if (s.op === 'drop_duplicates') { const seen = new Set<string>(); out = out.filter((r) => { const k = JSON.stringify(r); return !seen.has(k) && !!seen.add(k); }); }
    if (s.op === 'drop_missing') { const use = s.columns ?? cols.map((c) => c.name); out = out.filter((r) => use.every((c) => r[c] !== null)); }
    if (s.op === 'fill_missing') {
      const v = numbersOf(out, s.column); const counts = new Map<Cell, number>();
      out.forEach((r) => { if (r[s.column] !== null) counts.set(r[s.column], (counts.get(r[s.column]) ?? 0) + 1); });
      const fill = s.method === 'mean' ? mean(v) : s.method === 'median' ? median(v) : [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
      out.forEach((r) => { r[s.column] ??= fill; });
    }
    if (s.op === 'rename_column') {
      if (cols.some((c) => c.name === s.new_name)) throw new Fail(422, t(`A column “${s.new_name}” already exists.`, `Υπάρχει ήδη στήλη «${s.new_name}».`));
      cols = cols.map((c) => (c.name === s.column ? { ...c, name: s.new_name } : c));
      out = out.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k === s.column ? s.new_name : k, v])));
    }
    if (s.op === 'change_type') {
      cols = cols.map((c) => (c.name === s.column ? { ...c, type: s.type } : c));
      out.forEach((r) => { const v = r[s.column]; r[s.column] = v === null ? null : s.type === 'number' ? (Number.isFinite(Number(v)) ? Number(v) : null) : s.type === 'date' && Number.isNaN(Date.parse(String(v))) ? null : String(v); });
    }
    if (s.op === 'drop_column') { cols = cols.filter((c) => c.name !== s.column); out.forEach((r) => { delete r[s.column]; }); }
    if (s.op === 'filter_rows') out = out.filter((r) => {
      const v = r[s.column]; const w = s.value; if (v === null) return false;
      return { eq: v === w, ne: v !== w, gt: v > w, gte: v >= w, lt: v < w, lte: v <= w, contains: String(v).includes(String(w)) }[s.operator];
    });
  }
  if (!out.length || !cols.length) throw new Fail(422, t('No data is left after these steps.', 'Μετά τα βήματα δεν μένουν δεδομένα.'));
  return { rows: out, columns: cols };
}

function add(name: string, rows: Row[]) {
  const names = Object.keys(rows[0]);
  const columns = names.map((n) => {
    const vals = rows.map((r) => r[n]).filter((v) => v !== null);
    const type = vals.every((v) => typeof v === 'number') ? 'number' as const
      : vals.every((v) => /^\d{4}-\d\d-\d\d/.test(String(v))) ? 'date' as const : 'category' as const;
    return { name: n, type };
  });
  const id = String(table.size + 1 + Math.floor(rand() * 1e6));
  const meta: Dataset = { id, name, rows: rows.length, columns, created_at: new Date().toISOString(), config: autoConfig(columns), file_type: 'csv', parent_id: null };
  table.set(id, { meta, rows });
  log('upload', meta);
  return meta;
}
const demo = add(t('Sales 2026 (demo)', 'Πωλήσεις 2026 (demo)'), sampleRows());
demo.config.kpis = [
  { column: 'revenue', agg: 'sum', label: t('Revenue', 'Έσοδα'), format: 'currency' },
  { column: 'units', agg: 'sum', label: t('Units', 'Τεμάχια'), format: 'number' },
  { column: null, agg: 'count', label: t('Orders', 'Παραγγελίες'), format: 'number' },
  { column: 'discount', agg: 'avg', label: t('Average discount', 'Μέση έκπτωση'), format: 'percent' },
];
// Δεύτερο, παλιότερο αρχείο, για τη σελίδα Compare.
const older = add(t('Sales 2025 (demo)', 'Πωλήσεις 2025 (demo)'), sampleRows(2025));
older.config = structuredClone(demo.config);
older.created_at = new Date(Date.now() - 30 * DAY).toISOString();
activity.shift();

const num = (v: Cell) => (typeof v === 'number' ? v : 0);
function aggregate(rows: Row[], y: string | null | undefined, agg: Agg): number | null {
  if (agg === 'count') return y ? rows.filter((r) => r[y] !== null).length : rows.length;
  if (!rows.length) return null;
  const sum = rows.reduce((a, r) => a + num(r[y!]), 0);
  return agg === 'sum' ? sum : sum / rows.length;
}
function select(rows: Row[], meta: Dataset, from: string | null, to: string | null, filters: string[]) {
  const dc = meta.config.date_column;
  const by = new Map<string, Set<string>>();
  for (const f of filters) {
    const col = meta.columns.find((c) => f.startsWith(`${c.name}:`))?.name;
    if (!col) throw new Fail(422, t('Unknown filter column.', 'Άγνωστη στήλη φίλτρου.'));
    by.set(col, (by.get(col) ?? new Set()).add(f.slice(col.length + 1)));
  }
  return rows.filter((r) => (!dc || ((!from || String(r[dc]).slice(0, 10) >= from) && (!to || String(r[dc]).slice(0, 10) <= to)))
    && [...by].every(([c, vals]) => vals.has(String(r[c]))));
}
function chart(rows: Row[], meta: Dataset, p: URLSearchParams): ChartData {
  const x = p.get('x')!; const y = p.get('y'); const agg = p.get('agg') as Agg; const g = p.get('group_by');
  const isDate = meta.columns.find((c) => c.name === x)?.type === 'date';
  const key = (r: Row) => (isDate ? String(r[x]).slice(0, p.get('interval') === 'month' ? 7 : 10) : String(r[x]));
  const cells = new Map<string, Row[]>();
  const labels = new Set<string>(); const names = new Set<string>();
  for (const r of rows) {
    if (isDate && r[x] === null) continue;
    const l = key(r); const n = g ? String(r[g]) : (y ?? 'count');
    labels.add(l); names.add(n);
    const k = JSON.stringify([l, n]);
    const list = cells.get(k); if (list) list.push(r); else cells.set(k, [r]);
  }
  const ls = [...labels].sort();
  return { labels: ls, series: [...names].sort().map((n) => ({
    name: n, values: ls.map((l) => { const c = cells.get(JSON.stringify([l, n])); return c ? aggregate(c, y, agg) : null; }),
  })) };
}
function parseCsv(text: string): Row[] {
  const [head, ...lines] = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l) => l.split(','));
  if (!lines.length) throw new Fail(422, t('The file has no data rows.', 'Το αρχείο δεν έχει γραμμές δεδομένων.'));
  return lines.map((l) => Object.fromEntries(head.map((h, i) => {
    const v = (l[i] ?? '').trim();
    return [h.trim(), v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : v];
  })));
}

async function handle(method: string, path: string, p: URLSearchParams, body: unknown): Promise<unknown> {
  const b = (body ?? {}) as Record<string, unknown>;
  if (path === '/auth/login' || path === '/auth/register') return { access_token: 'mock', user };
  if (path === '/auth/me') return { ...Object.assign(user, method === 'PATCH' ? { name: b.name } : {}) };
  if (path === '/auth/password') return null;
  if (path === '/config') return { demo: false, max_upload_mb: 20 };
  if (path === '/overview') {
    return { total_datasets: table.size, total_rows: [...table.values()].reduce((a, t) => a + t.meta.rows, 0), total_analyses: activity.filter((a) => a.kind === 'analysis').length, recent_activity: activity.slice(0, 10) };
  }
  if (path === '/ai/status') return { enabled: true };
  if (path === '/datasets/demo') return add(t('Demo sales.csv', 'Demo πωλήσεις.csv'), sampleRows());
  if (path === '/datasets' && method === 'GET') return [...table.values()].map((t) => t.meta);
  if (path === '/datasets') {
    const file = (body as FormData).get('file') as File;
    if (!/\.csv$/i.test(file.name)) throw new Fail(415, t('The demo version only accepts CSV.', 'Η demo έκδοση δέχεται μόνο CSV.'));
    return add(file.name, parseCsv(await file.text()));
  }
  if (path === '/reports') return reports;
  if (path.startsWith('/reports/')) {
    if (method !== 'DELETE') throw new Fail(415, t('The demo version does not create PDFs.', 'Η demo έκδοση δεν φτιάχνει PDF.'));
    reports = reports.filter((r) => String(r.id) !== path.split('/')[2]);
    return null;
  }
  const parts = path.split('/').slice(2).map(decodeURIComponent);
  const entry = table.get(parts[0]);
  if (!entry) throw new Fail(404, t('Dataset not found.', 'Το dataset δεν βρέθηκε.'));
  const { meta } = entry;
  const action = parts.slice(1).join('/');
  if (method === 'DELETE') { table.delete(parts[0]); log('delete', meta); return null; }
  if (action === 'clean') {
    const steps = b.steps as CleanStep[]; const res = clean(entry.rows, meta.columns, steps);
    const id = String(Date.now());
    const kpis = meta.config.kpis.filter((k) => !k.column || res.columns.some((c) => c.name === k.column));
    const dataset: Dataset = { ...meta, id, name: (b.name as string) || `${meta.name} ${t('(cleaned)', '(καθαρό)')}`, rows: res.rows.length, columns: res.columns, parent_id: meta.id, created_at: new Date().toISOString(), config: { date_column: res.columns.find((c) => c.type === 'date')?.name ?? null, kpis } };
    table.set(id, { meta: dataset, rows: res.rows }); log('clean', dataset);
    const before = totals(entry.rows, meta.columns); const after = totals(res.rows, res.columns);
    history.unshift({ dataset_id: id, name: dataset.name, steps, before, after, created_at: dataset.created_at });
    return { dataset, before, after };
  }
  if (action === 'cleaning-history') return history.filter((h) => h.dataset_id === meta.id || table.get(String(h.dataset_id))?.meta.parent_id === meta.id);
  if (action === 'summary') {
    if (!activity.some((a) => a.kind === 'analysis' && a.dataset_id === meta.id)) log('analysis', meta);
    const t = totals(entry.rows, meta.columns);
    return { rows: t.rows, columns: t.columns, missing_total: t.missing, duplicate_rows: t.duplicates, column_stats: meta.columns.map((c) => {
      const all = entry.rows.map((r) => r[c.name]).filter((v) => v !== null); const v = numbersOf(entry.rows, c.name); const isNum = c.type === 'number';
      const text = c.type === 'date' ? all.map(String).sort() : [];
      return { name: c.name, type: c.type, missing: entry.rows.length - all.length, unique: new Set(all).size, mean: isNum ? mean(v) : null, median: isNum ? median(v) : null, std: isNum ? std(v) : null, min: (isNum ? v[0] : text[0]) ?? null, max: (isNum ? v[v.length - 1] : text[text.length - 1]) ?? null };
    }) };
  }
  if (action === 'correlations') {
    const columns = meta.columns.filter((c) => c.type === 'number').map((c) => c.name);
    return { columns, matrix: columns.map((a) => columns.map((z) => {
      const pairs = entry.rows.filter((r) => r[a] !== null && r[z] !== null).map((r) => [num(r[a]), num(r[z])]);
      const ma = mean(pairs.map((q) => q[0])) ?? 0; const mz = mean(pairs.map((q) => q[1])) ?? 0;
      const d = Math.sqrt(pairs.reduce((s, q) => s + (q[0] - ma) ** 2, 0) * pairs.reduce((s, q) => s + (q[1] - mz) ** 2, 0));
      return d ? pairs.reduce((s, q) => s + (q[0] - ma) * (q[1] - mz), 0) / d : null;
    })) };
  }
  if (method === 'PATCH') { Object.assign(meta, b); return { ...meta }; }
  if (parts[1] === 'columns') return { values: [...new Set(entry.rows.map((r) => r[parts[2]]))].filter((v) => v !== null).map(String).sort() };

  const isPost = method === 'POST';
  const from = isPost ? (b.from as string) ?? null : p.get('from');
  const to = isPost ? (b.to as string) ?? null : p.get('to');
  const filters = isPost ? ((b.filters as { column: string; value: string }[]) ?? []).map((f) => `${f.column}:${f.value}`) : p.getAll('filter');
  const rows = select(entry.rows, meta, from, to, filters);

  switch (action) {
    case 'reports': {
      const report = { id: Date.now(), title: String(b.title), dataset_id: meta.id, dataset_name: meta.name, created_at: new Date().toISOString() };
      reports = [report, ...reports]; log('report', meta);
      return report;
    }
    case 'rows': {
      const size = Number(p.get('page_size')); const at = (Number(p.get('page')) - 1) * size;
      return { items: rows.slice(at, at + size), total: rows.length };
    }
    case 'kpis': {
      let prev: Row[] | null = null;
      if (from && to && meta.config.date_column) {
        const span = Date.parse(to) - Date.parse(from) + DAY;
        prev = select(entry.rows, meta, iso(new Date(Date.parse(from) - span)), iso(new Date(Date.parse(from) - DAY)), filters);
      }
      return meta.config.kpis.map((k, i) => {
        const value = aggregate(rows, k.column, k.agg);
        const before = prev && aggregate(prev, k.column, k.agg);
        return { key: `kpi-${i}`, label: k.label, format: k.format, value, change_pct: before && value !== null ? value / before - 1 : null };
      });
    }
    case 'scatter': {
      const all = rows.filter((r) => r[p.get('x')!] !== null && r[p.get('y')!] !== null).map((r) => [num(r[p.get('x')!]), num(r[p.get('y')!])]);
      return { points: all.slice(0, Number(p.get('limit'))), total: all.length };
    }
    case 'histogram': {
      const v = numbersOf(rows, p.get('column')!); const n = Number(p.get('bins')); if (!v.length) return { bins: [] };
      const lo = v[0]; const w = (v[v.length - 1] - lo) / n || 1;
      const bins = Array.from({ length: n }, (_, i) => ({ from: lo + i * w, to: lo + (i + 1) * w, count: 0 }));
      v.forEach((z) => { bins[Math.min(n - 1, Math.floor((z - lo) / w))].count++; });
      return { bins };
    }
    case 'chart': return chart(rows, meta, p);
    case 'totals': {
      const measures = p.getAll('measure');
      if (!measures.length || measures.length > 40) throw new Fail(422, t('Between 1 and 40 measures are needed.', 'Χρειάζονται από 1 έως 40 μετρήσεις.'));
      return { values: measures.map((m) => {
        const at = m.indexOf(':'); const agg = m.slice(0, at) as Agg; const column = m.slice(at + 1);
        if (column ? !meta.columns.some((c) => c.name === column && (agg === 'count' || c.type === 'number')) : agg !== 'count') throw new Fail(422, t(`Unknown measure: ${m}`, `Άγνωστη μέτρηση: ${m}`));
        return aggregate(rows, column, agg);
      }) };
    }
    case 'export': {
      if (p.get('format') !== 'csv') throw new Fail(415, t('The demo version only exports CSV.', 'Η demo έκδοση εξάγει μόνο CSV.'));
      const names = meta.columns.map((c) => c.name);
      return new Blob(['\uFEFF' + [names, ...rows.map((r) => names.map((n) => r[n] ?? ''))].map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
    }
    case 'ml/forecast': {
      if (!meta.config.date_column) throw new Fail(422, t('A forecast needs a date column.', 'Η πρόβλεψη χρειάζεται στήλη ημερομηνίας.'));
      const q = new URLSearchParams(p); q.set('x', meta.config.date_column); q.delete('group_by');
      const c = chart(rows, meta, q);
      if (c.labels.length < 6) throw new Fail(422, t('A forecast needs at least 6 periods of data.', 'Χρειάζονται τουλάχιστον 6 περίοδοι δεδομένων για πρόβλεψη.'));
      const v = c.series[0].values.map((n) => n ?? 0); const n = v.length; const h = Number(p.get('periods'));
      const mx = (n - 1) / 2; const my = v.reduce((a, z) => a + z, 0) / n;
      const slope = v.reduce((a, z, i) => a + (i - mx) * (z - my), 0) / v.reduce((a, _, i) => a + (i - mx) ** 2, 0);
      const fit = (i: number) => my + slope * (i - mx);
      const mae = v.reduce((a, z, i) => a + Math.abs(z - fit(i)), 0) / n;
      const blanks = Array<null>(n).fill(null); const steps = Array.from({ length: h }, (_, i) => n + i);
      const month = p.get('interval') === 'month'; const last = new Date(c.labels[n - 1].padEnd(10, '-01'));
      const next = steps.map((_, i) => (month
        ? iso(new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + i + 1, 1))).slice(0, 7)
        : iso(new Date(last.getTime() + (i + 1) * DAY))));
      return {
        labels: [...c.labels, ...next], actual: [...v, ...steps.map(() => null)], predicted: [...blanks, ...steps.map(fit)],
        lower: [...blanks, ...steps.map((i) => fit(i) - 2 * mae)], upper: [...blanks, ...steps.map((i) => fit(i) + 2 * mae)], metrics: { mae },
      };
    }
    case 'ml/anomalies': {
      const c = p.get('column')!; const v = rows.map((r) => num(r[c]));
      if (v.length < 10) throw new Fail(422, t('At least 10 rows are needed.', 'Χρειάζονται τουλάχιστον 10 γραμμές.'));
      const m = v.reduce((a, z) => a + z, 0) / v.length; const sd = Math.sqrt(v.reduce((a, z) => a + (z - m) ** 2, 0) / v.length) || 1;
      const all = rows.map((row) => ({ row, score: Math.abs(num(row[c]) - m) / sd })).filter((a) => a.score > 3).sort((a, z) => z.score - a.score);
      return { items: all.slice(0, Number(p.get('limit'))), total: all.length };
    }
    case 'ml/segments': {
      const cols = p.getAll('columns'); const k = Number(p.get('k') ?? 3);
      if (rows.length < k * 2) throw new Fail(422, t('Not enough data for segments.', 'Λίγα δεδομένα για ομαδοποίηση.'));
      const sorted = [...rows].sort((a, z) => num(a[cols[0]]) - num(z[cols[0]])); const size = Math.ceil(sorted.length / k);
      return { segments: Array.from({ length: k }, (_, i) => sorted.slice(i * size, (i + 1) * size)).filter((s) => s.length)
        .map((s, i) => ({ id: i, size: s.length, averages: Object.fromEntries(cols.map((c) => [c, aggregate(s, c, 'avg')])) })) };
    }
    case 'ml/estimate/model': {
      const target = String(b.target); const v = numbersOf(rows, target); const m = mean(v) ?? 0;
      const names = (b.columns as string[] | undefined) ?? meta.columns.filter((c) => c.type !== 'date' && c.name !== target).map((c) => c.name);
      const baseline = mean(v.map((z) => Math.abs(z - m))) ?? 0;
      return {
        target, rows: v.length, skipped: [], metrics: { mae: baseline / 3, baseline_mae: baseline, margin: baseline / 2 },
        features: names.map((name) => {
          const n = numbersOf(rows, name);
          if (meta.columns.find((c) => c.name === name)?.type === 'number') return { name, type: 'number', importance: 1 / names.length, min: n[0], max: n[n.length - 1], typical: median(n) };
          const options = [...new Set(rows.map((r) => String(r[name])))];
          return { name, type: 'category', importance: 1 / names.length, options, typical: options[0] };
        }),
      };
    }
    case 'ml/estimate': { const m = mean(numbersOf(rows, String(b.target))) ?? 0; return { value: m, low: m * 0.8, high: m * 1.2, outside: [] }; }
    case 'ai/insights': return { summary: t(`Test summary for ${rows.length} rows. It does not come from a real AI.`, `Δοκιμαστική σύνοψη για ${rows.length} γραμμές. Δεν προέρχεται από πραγματικό AI.`), highlights: [t('First test point.', 'Πρώτο δοκιμαστικό σημείο.'), t('Second test point.', 'Δεύτερο δοκιμαστικό σημείο.')] };
    case 'ai/ask': return { answer: t(`Test answer to “${String(b.question)}”. It does not come from a real AI.`, `Δοκιμαστική απάντηση στην ερώτηση «${String(b.question)}». Δεν προέρχεται από πραγματικό AI.`) };
  }
  throw new Fail(404, t('Unknown endpoint.', 'Άγνωστο endpoint.'));
}

export async function mockFetch(method: string, path: string, params: URLSearchParams, body: unknown): Promise<Response> {
  await new Promise((r) => setTimeout(r, path.includes('/ai/') ? 900 : 150));
  try {
    const out = await handle(method, path, params, body);
    return out instanceof Blob ? new Response(out) : new Response(JSON.stringify(out));
  } catch (e) {
    if (e instanceof Fail) return new Response(JSON.stringify({ detail: e.message }), { status: e.status });
    throw e;
  }
}
