import type { CleanStep, Column, Operator } from '../services/types';
import { TYPE_LABEL } from './format';

export const OP_LABEL: Record<CleanStep['op'], string> = {
  drop_duplicates: 'Αφαίρεση διπλών γραμμών', drop_missing: 'Αφαίρεση γραμμών με κενά', fill_missing: 'Συμπλήρωση κενών',
  rename_column: 'Μετονομασία στήλης', change_type: 'Αλλαγή τύπου στήλης', drop_column: 'Διαγραφή στήλης', filter_rows: 'Κράτησε μόνο γραμμές όπου…',
};
export const METHOD_LABEL = { mean: 'Μέσος όρος', median: 'Διάμεσος', mode: 'Συχνότερη τιμή' };
export const OPERATOR_LABEL: Record<Operator, string> = {
  eq: 'είναι ίσο με', ne: 'είναι διάφορο από', gt: 'είναι μεγαλύτερο από', gte: 'είναι τουλάχιστον', lt: 'είναι μικρότερο από', lte: 'είναι το πολύ', contains: 'περιέχει',
};
export const operatorsFor = (type?: Column['type']): Operator[] => (type === 'category' ? ['eq', 'ne', 'contains'] : ['eq', 'ne', 'gt', 'gte', 'lt', 'lte']);

/** Οι στήλες όπως θα είναι μετά τα βήματα, αφού κάθε βήμα βλέπει το αποτέλεσμα του προηγούμενου. */
export function columnsAfter(columns: Column[], steps: CleanStep[]): Column[] {
  return steps.reduce((cols, s) => {
    if (s.op === 'drop_column') return cols.filter((c) => c.name !== s.column);
    if (s.op === 'rename_column' && s.new_name.trim()) return cols.map((c) => (c.name === s.column ? { ...c, name: s.new_name.trim() } : c));
    if (s.op === 'change_type') return cols.map((c) => (c.name === s.column ? { ...c, type: s.type } : c));
    return cols;
  }, columns);
}

export function defaultStep(op: CleanStep['op'], columns: Column[]): CleanStep {
  const first = columns[0]?.name ?? '';
  switch (op) {
    case 'drop_duplicates': return { op };
    case 'drop_missing': return { op };
    case 'fill_missing': return { op, column: first, method: columns[0]?.type === 'number' ? 'median' : 'mode' };
    case 'rename_column': return { op, column: first, new_name: '' };
    case 'change_type': return { op, column: first, type: 'category' };
    case 'drop_column': return { op, column: first };
    case 'filter_rows': return { op, column: first, operator: 'eq', value: '' };
  }
}

/** Μήνυμα αν το βήμα δεν μπορεί να εκτελεστεί, αλλιώς null. */
export function stepProblem(step: CleanStep, columns: Column[]): string | null {
  if (!('column' in step)) return null;
  const col = columns.find((c) => c.name === step.column);
  if (!col) return `Η στήλη «${step.column}» δεν υπάρχει σε αυτό το σημείο.`;
  if (step.op === 'fill_missing' && step.method !== 'mode' && col.type !== 'number') return 'Μέσος όρος και διάμεσος θέλουν αριθμητική στήλη.';
  if (step.op === 'rename_column') {
    if (!step.new_name.trim()) return 'Γράψε το νέο όνομα.';
    if (columns.some((c) => c.name === step.new_name.trim())) return 'Υπάρχει ήδη στήλη με αυτό το όνομα.';
  }
  if (step.op === 'filter_rows') {
    if (String(step.value).trim() === '') return 'Γράψε μια τιμή.';
    if (col.type === 'number' && !Number.isFinite(Number(step.value))) return 'Η τιμή πρέπει να είναι αριθμός.';
    if (!operatorsFor(col.type).includes(step.operator)) return 'Αυτή η σύγκριση δεν ταιριάζει στη στήλη.';
  }
  return null;
}

/** Η μορφή που στέλνεται στο API: καθαρά ονόματα και αριθμοί ως αριθμοί. */
export function finalizeStep(step: CleanStep, columns: Column[]): CleanStep {
  if (step.op === 'rename_column') return { ...step, new_name: step.new_name.trim() };
  if (step.op === 'filter_rows') return { ...step, value: columns.find((c) => c.name === step.column)?.type === 'number' ? Number(step.value) : String(step.value).trim() };
  return step;
}

export function describeStep(s: CleanStep): string {
  switch (s.op) {
    case 'drop_duplicates': return OP_LABEL[s.op];
    case 'drop_missing': return s.columns?.length ? `${OP_LABEL[s.op]} σε: ${s.columns.join(', ')}` : OP_LABEL[s.op];
    case 'fill_missing': return `Συμπλήρωση κενών στη «${s.column}» με: ${METHOD_LABEL[s.method].toLowerCase()}`;
    case 'rename_column': return `Μετονομασία «${s.column}» σε «${s.new_name}»`;
    case 'change_type': return `Η «${s.column}» έγινε ${TYPE_LABEL[s.type]}`;
    case 'drop_column': return `Διαγραφή στήλης «${s.column}»`;
    case 'filter_rows': return `Μόνο γραμμές όπου «${s.column}» ${OPERATOR_LABEL[s.operator]} ${s.value}`;
  }
}
