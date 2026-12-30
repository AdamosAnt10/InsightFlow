import { language, t } from '../lib/i18n';
import { ApiError } from './error';
import type {
  Agg, Anomalies, ChartData, ChartQuery, Dataset, DatasetConfig, Estimate, EstimateModel, Forecast, ForecastQuery,
  CleanHistoryItem, CleanResult, CleanStep, Correlations, Histogram, Insights, Kpi, NewReport, Overview, ReportItem, RowsPage, Scatter, Scope,
  Segments, Session, Summary, User,
} from './types';

const TOKEN_KEY = 'insightflow.token';
const ENDS_KEY = 'insightflow.session-ends';
export const IS_MOCK = import.meta.env.MODE === 'mock';

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

export const token = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (value: string, seconds?: number) => {
    sessionStorage.setItem(TOKEN_KEY, value);
    if (seconds) sessionStorage.setItem(ENDS_KEY, String(Date.now() + seconds * 1000)); else sessionStorage.removeItem(ENDS_KEY);
  },
  /** Πόσα ms μένουν στη σύνδεση, με το ρολόι του browser. null αν δεν είναι γνωστό. */
  left: () => { const ends = Number(sessionStorage.getItem(ENDS_KEY)); return ends ? ends - Date.now() : null; },
  clear: () => { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(ENDS_KEY); },
};

const OFFLINE = t('Cannot reach the server. Check that the backend is running.', 'Δεν υπάρχει σύνδεση με τον server. Έλεγξε ότι το backend τρέχει.');
const UNREADABLE = t('The browser could not read the file. Close it if it is open in another program, or copy it to Downloads, and choose it again.', 'Ο browser δεν μπόρεσε να διαβάσει το αρχείο. Κλείσ’ το αν είναι ανοιχτό σε άλλο πρόγραμμα, ή αντίγραψέ το στις Λήψεις, και διάλεξέ το ξανά.');

function failure(status: number, body: unknown, path: string) {
  // Το 401 στο login σημαίνει λάθος κωδικό, όχι ληγμένη σύνδεση.
  if (status === 401 && path !== '/auth/login') onUnauthorized();
  const detail = body && typeof body === 'object' && 'detail' in body ? body.detail : null;
  return new ApiError(status, typeof detail === 'string' ? detail : t(`Something went wrong (error ${status}).`, `Κάτι πήγε στραβά (σφάλμα ${status}).`));
}

interface Options { params?: URLSearchParams; json?: unknown; form?: FormData; signal?: AbortSignal }

async function send(method: string, path: string, o: Options = {}): Promise<Response> {
  const query = o.params?.size ? `?${o.params}` : '';
  const headers: Record<string, string> = { 'Accept-Language': language };
  const auth = token.get();
  if (auth) headers.Authorization = `Bearer ${auth}`;
  if (o.json !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    if (import.meta.env.MODE === 'mock') {
      const { mockFetch } = await import('./mock');
      res = await mockFetch(method, path, o.params ?? new URLSearchParams(), o.json ?? o.form);
    } else {
      res = await fetch(`/api${path}${query}`, {
        method, headers, signal: o.signal,
        body: o.form ?? (o.json !== undefined ? JSON.stringify(o.json) : undefined),
      });
    }
  } catch (e) {
    if (o.signal?.aborted) throw e;
    throw new ApiError(0, OFFLINE);
  }
  if (res.ok) return res;
  throw failure(res.status, await res.json().catch(() => null), path);
}

/** XMLHttpRequest, γιατί το fetch δεν δίνει πρόοδο ανεβάσματος. */
function uploadWithProgress(form: FormData, onProgress: (share: number) => void): Promise<Dataset> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/datasets');
    xhr.setRequestHeader('Accept-Language', language);
    const auth = token.get();
    if (auth) xhr.setRequestHeader('Authorization', `Bearer ${auth}`);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onerror = () => reject(new ApiError(0, OFFLINE));
    xhr.onload = () => {
      let body: unknown = null;
      try { body = JSON.parse(xhr.responseText); } catch { /* μη-JSON απάντηση, π.χ. από proxy */ }
      if (xhr.status >= 200 && xhr.status < 300 && body) resolve(body as Dataset);
      else reject(failure(xhr.status, body, '/datasets'));
    };
    xhr.send(form);
  });
}

const json = async <T>(method: string, path: string, o?: Options): Promise<T> =>
  (await send(method, path, o)).json() as Promise<T>;

export type DemoKind = 'sales' | 'staff' | 'stock';
type Id = Dataset['id'];
const ds = (id: Id) => `/datasets/${encodeURIComponent(id)}`;

function withScope(scope: Scope, extra: Record<string, string | number | undefined> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '') p.set(k, String(v));
  if (scope.from) p.set('from', scope.from);
  if (scope.to) p.set('to', scope.to);
  for (const f of scope.filters) p.append('filter', `${f.column}:${f.value}`);
  return p;
}
const scopeBody = (s: Scope) => ({
  ...(s.from && { from: s.from }), ...(s.to && { to: s.to }),
  ...(s.filters.length && { filters: s.filters }),
});

export const api = {
  login: (email: string, password: string) => json<Session>('POST', '/auth/login', { json: { email, password } }),
  register: (name: string, email: string, password: string) =>
    json<Session>('POST', '/auth/register', { json: { name, email, password } }),
  config: (signal?: AbortSignal) => json<{ demo: boolean; max_upload_mb: number }>('GET', '/config', { signal }),
  me: (signal?: AbortSignal) => json<User>('GET', '/auth/me', { signal }),
  updateMe: (name: string) => json<User>('PATCH', '/auth/me', { json: { name } }),
  changePassword: async (current_password: string, new_password: string) => {
    await send('POST', '/auth/password', { json: { current_password, new_password } });
  },

  datasets: (signal?: AbortSignal) => json<Dataset[]>('GET', '/datasets', { signal }),
  upload: async (file: File, onProgress: (share: number) => void) => {
    // Διαβάζεται πρώτα ολόκληρο: αλλιώς ένα αρχείο που δεν ανοίγει μοιάζει με σφάλμα σύνδεσης.
    const content = await file.arrayBuffer().catch(() => { throw new ApiError(0, UNREADABLE); });
    const form = new FormData();
    form.append('file', new Blob([content], { type: file.type }), file.name);
    return IS_MOCK ? json<Dataset>('POST', '/datasets', { form }) : uploadWithProgress(form, onProgress);
  },
  addDemo: (kind: DemoKind) => json<Dataset>('POST', '/datasets/demo', { params: new URLSearchParams({ kind }) }),
  overview: (signal?: AbortSignal) => json<Overview>('GET', '/overview', { signal }),
  summary: (id: Id, signal?: AbortSignal) => json<Summary>('GET', `${ds(id)}/summary`, { signal }),
  correlations: (id: Id, signal?: AbortSignal) => json<Correlations>('GET', `${ds(id)}/correlations`, { signal }),
  clean: (id: Id, steps: CleanStep[], name?: string) =>
    json<CleanResult>('POST', `${ds(id)}/clean`, { json: { ...(name && { name }), steps } }),
  cleaningHistory: (id: Id, signal?: AbortSignal) => json<CleanHistoryItem[]>('GET', `${ds(id)}/cleaning-history`, { signal }),
  scatter: (id: Id, scope: Scope, x: string, y: string, signal?: AbortSignal) =>
    json<Scatter>('GET', `${ds(id)}/scatter`, { params: withScope(scope, { x, y, limit: 1000 }), signal }),
  histogram: (id: Id, scope: Scope, column: string, bins: number, signal?: AbortSignal) =>
    json<Histogram>('GET', `${ds(id)}/histogram`, { params: withScope(scope, { column, bins }), signal }),
  updateDataset: (id: Id, patch: { name?: string; config?: DatasetConfig }) => json<Dataset>('PATCH', ds(id), { json: patch }),
  deleteDataset: async (id: Id) => { await send('DELETE', ds(id)); },
  columnValues: async (id: Id, column: string, signal?: AbortSignal) =>
    (await json<{ values: (string | null)[] }>('GET', `${ds(id)}/columns/${encodeURIComponent(column)}/values`, { signal })).values,

  rows: (id: Id, scope: Scope, page: number, pageSize: number, signal?: AbortSignal) =>
    json<RowsPage>('GET', `${ds(id)}/rows`, { params: withScope(scope, { page, page_size: pageSize }), signal }),
  kpis: (id: Id, scope: Scope, signal?: AbortSignal) => json<Kpi[]>('GET', `${ds(id)}/kpis`, { params: withScope(scope), signal }),
  chart: (id: Id, scope: Scope, q: ChartQuery, signal?: AbortSignal) =>
    json<ChartData>('GET', `${ds(id)}/chart`, { params: withScope(scope, { ...q }), signal }),
  /** Μία τιμή για κάθε measure, με την ίδια σειρά. Έως 40 μαζί. Χωρίς στήλη μετρά όλες τις γραμμές. */
  totals: async (id: Id, scope: Scope, measures: { agg: Agg; column: string | null }[], signal?: AbortSignal) => {
    const params = withScope(scope);
    measures.forEach((m) => params.append('measure', `${m.agg}:${m.column ?? ''}`));
    return (await json<{ values: (number | null)[] }>('GET', `${ds(id)}/totals`, { params, signal })).values;
  },
  exportFile: async (id: Id, scope: Scope, format: 'csv' | 'xlsx') =>
    (await send('GET', `${ds(id)}/export`, { params: withScope(scope, { format }) })).blob(),

  forecast: (id: Id, scope: Scope, q: ForecastQuery, signal?: AbortSignal) =>
    json<Forecast>('GET', `${ds(id)}/ml/forecast`, { params: withScope(scope, { ...q }), signal }),
  anomalies: (id: Id, scope: Scope, column: string, limit: number, signal?: AbortSignal) =>
    json<Anomalies>('GET', `${ds(id)}/ml/anomalies`, { params: withScope(scope, { column, limit }), signal }),
  segments: (id: Id, scope: Scope, columns: string[], k: number | undefined, signal?: AbortSignal) => {
    const params = withScope(scope, { k });
    columns.forEach((c) => params.append('columns', c));
    return json<Segments>('GET', `${ds(id)}/ml/segments`, { params, signal });
  },

  /** columns null: διαλέγει ο server. */
  estimateModel: (id: Id, scope: Scope, target: string, columns: string[] | null) =>
    json<EstimateModel>('POST', `${ds(id)}/ml/estimate/model`, { json: { target, ...(columns && { columns }), ...scopeBody(scope) } }),
  estimate: (id: Id, scope: Scope, target: string, columns: string[], values: Record<string, number | string | null>) =>
    json<Estimate>('POST', `${ds(id)}/ml/estimate`, { json: { target, columns, values, ...scopeBody(scope) } }),

  aiStatus: (signal?: AbortSignal) => json<{ enabled: boolean }>('GET', '/ai/status', { signal }),
  insights: (id: Id, scope: Scope, signal?: AbortSignal) =>
    json<Insights>('POST', `${ds(id)}/ai/insights`, { json: scopeBody(scope), signal }),
  ask: (id: Id, scope: Scope, question: string, signal?: AbortSignal) =>
    json<{ answer: string }>('POST', `${ds(id)}/ai/ask`, { json: { question, ...scopeBody(scope) }, signal }),

  reports: (signal?: AbortSignal) => json<ReportItem[]>('GET', '/reports', { signal }),
  createReport: (id: Id, scope: Scope, report: NewReport) =>
    json<ReportItem>('POST', `${ds(id)}/reports`, { json: { ...report, ...scopeBody(scope) } }),
  reportPdf: async (id: ReportItem['id']) => (await send('GET', `/reports/${encodeURIComponent(id)}/pdf`)).blob(),
  deleteReport: async (id: ReportItem['id']) => { await send('DELETE', `/reports/${encodeURIComponent(id)}`); },
};
