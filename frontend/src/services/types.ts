export type ColumnType = 'number' | 'date' | 'category';
export type Agg = 'sum' | 'avg' | 'count';
export type Interval = 'day' | 'month';
export type ValueFormat = 'number' | 'currency' | 'percent';
export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;

export interface User { id: number | string; name: string; email: string }
/** expires_in: δευτερόλεπτα μέχρι να ζητηθεί ξανά ο κωδικός. */
export interface Session { access_token: string; expires_in?: number; user: User }
export interface Column { name: string; type: ColumnType }

/** column = null μόνο με agg = "count" (όλες οι γραμμές). */
export interface KpiConfig { column: string | null; agg: Agg; label: string; format: ValueFormat }
export interface DatasetConfig { date_column: string | null; kpis: KpiConfig[] }
export interface Dataset {
  id: number | string;
  name: string;
  rows: number;
  columns: Column[];
  created_at: string;
  config: DatasetConfig;
  file_type: 'csv' | 'xlsx';
  /** Όχι null = καθαρισμένη έκδοση άλλου dataset. */
  parent_id: number | string | null;
}

export interface Filter { column: string; value: string }
/** Τα φίλτρα της σελίδας. Ίδια στήλη = OR, διαφορετικές στήλες = AND. */
export interface Scope { from: string; to: string; filters: Filter[] }

export interface RowsPage { items: Row[]; total: number }
export interface Kpi { key: string; label: string; value: number | null; format: ValueFormat; change_pct: number | null }
export interface ChartData { labels: string[]; series: { name: string; values: (number | null)[] }[] }
export interface ChartQuery { x: string; y?: string; agg: Agg; interval?: Interval; group_by?: string }

export interface ForecastQuery { y?: string; agg: Agg; interval: Interval; periods: number }
export interface Forecast {
  labels: string[];
  actual: (number | null)[];
  predicted: (number | null)[];
  lower: (number | null)[];
  upper: (number | null)[];
  metrics: { mae: number | null };
}
export interface Anomalies { items: { row: Row; score: number }[]; total: number }
export interface Segments { segments: { id: number | string; size: number; averages: Record<string, number | null> }[] }
export type EstimateFeature = { name: string; importance: number } & (
  { type: 'number'; min: number; max: number; typical: number } | { type: 'category'; options: string[]; typical: string });
export interface EstimateModel {
  target: string; rows: number; features: EstimateFeature[]; skipped: string[];
  metrics: { mae: number; baseline_mae: number; margin: number };
}
export interface Estimate { value: number; low: number; high: number; outside: string[] }
export interface Insights { summary: string; highlights: string[] }

export type ActivityKind = 'upload' | 'clean' | 'analysis' | 'report' | 'delete';
export interface Activity { id: number | string; kind: ActivityKind; dataset_id: Dataset['id'] | null; dataset_name: string; created_at: string }
export interface Overview { total_datasets: number; total_rows: number; total_analyses: number; recent_activity: Activity[] }

export interface ColumnStats {
  name: string; type: ColumnType; missing: number; unique: number;
  mean: number | null; median: number | null; std: number | null; min: number | string | null; max: number | string | null;
}
export interface Summary { rows: number; columns: number; missing_total: number; duplicate_rows: number; column_stats: ColumnStats[] }
export interface Correlations { columns: string[]; matrix: (number | null)[][] }

export type Operator = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains';
export type CleanStep =
  | { op: 'drop_duplicates' }
  | { op: 'drop_missing'; columns?: string[] }
  | { op: 'fill_missing'; column: string; method: 'mean' | 'median' | 'mode' }
  | { op: 'rename_column'; column: string; new_name: string }
  | { op: 'change_type'; column: string; type: ColumnType }
  | { op: 'drop_column'; column: string }
  | { op: 'filter_rows'; column: string; operator: Operator; value: string | number };
export interface CleanTotals { rows: number; columns: number; missing: number; duplicates: number }
export interface CleanResult { dataset: Dataset; before: CleanTotals; after: CleanTotals }
export interface CleanHistoryItem { dataset_id: Dataset['id']; name: string; steps: CleanStep[]; before: CleanTotals; after: CleanTotals; created_at: string }

export interface Scatter { points: [number, number][]; total: number }
export interface Histogram { bins: { from: number; to: number; count: number }[] }
export interface NewReport { title: string; insights: boolean }
export interface ReportItem { id: number | string; title: string; dataset_id: Dataset['id'] | null; dataset_name: string; created_at: string }
