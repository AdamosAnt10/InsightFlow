import type { CleanStep, Column, Operator } from '../services/types';
import { t } from './i18n';
import { TYPE_LABEL } from './format';

export const OP_LABEL: Record<CleanStep['op'], string> = {
  drop_duplicates: t('Remove duplicate rows', 'Αφαίρεση διπλών γραμμών'), drop_missing: t('Remove rows with missing values', 'Αφαίρεση γραμμών με κενά'), fill_missing: t('Fill missing values', 'Συμπλήρωση κενών'),
  rename_column: t('Rename column', 'Μετονομασία στήλης'), change_type: t('Change column type', 'Αλλαγή τύπου στήλης'), drop_column: t('Delete column', 'Διαγραφή στήλης'), filter_rows: t('Keep only rows where…', 'Κράτησε μόνο γραμμές όπου…'),
};
export const METHOD_LABEL = { mean: t('Average', 'Μέσος όρος'), median: t('Median', 'Διάμεσος'), mode: t('Most common value', 'Συχνότερη τιμή') };
export const OPERATOR_LABEL: Record<Operator, string> = {
  eq: t('equals', 'είναι ίσο με'), ne: t('is not', 'είναι διάφορο από'), gt: t('is greater than', 'είναι μεγαλύτερο από'), gte: t('is at least', 'είναι τουλάχιστον'), lt: t('is less than', 'είναι μικρότερο από'), lte: t('is at most', 'είναι το πολύ'), contains: t('contains', 'περιέχει'),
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
  if (!col) return t(`Column “${step.column}” does not exist at this point.`, `Η στήλη «${step.column}» δεν υπάρχει σε αυτό το σημείο.`);
  if (step.op === 'fill_missing' && step.method !== 'mode' && col.type !== 'number') return t('Average and median need a number column.', 'Μέσος όρος και διάμεσος θέλουν αριθμητική στήλη.');
  if (step.op === 'rename_column') {
    if (!step.new_name.trim()) return t('Enter the new name.', 'Γράψε το νέο όνομα.');
    if (columns.some((c) => c.name === step.new_name.trim())) return t('A column with this name already exists.', 'Υπάρχει ήδη στήλη με αυτό το όνομα.');
  }
  if (step.op === 'filter_rows') {
    if (String(step.value).trim() === '') return t('Enter a value.', 'Γράψε μια τιμή.');
    if (col.type === 'number' && !Number.isFinite(Number(step.value))) return t('The value must be a number.', 'Η τιμή πρέπει να είναι αριθμός.');
    if (!operatorsFor(col.type).includes(step.operator)) return t('This comparison does not suit the column.', 'Αυτή η σύγκριση δεν ταιριάζει στη στήλη.');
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
    case 'drop_missing': return s.columns?.length ? `${OP_LABEL[s.op]} ${t('in', 'σε')}: ${s.columns.join(', ')}` : OP_LABEL[s.op];
    case 'fill_missing': return t(`Filled missing values in “${s.column}” with: ${METHOD_LABEL[s.method].toLowerCase()}`, `Συμπλήρωση κενών στη «${s.column}» με: ${METHOD_LABEL[s.method].toLowerCase()}`);
    case 'rename_column': return t(`Renamed “${s.column}” to “${s.new_name}”`, `Μετονομασία «${s.column}» σε «${s.new_name}»`);
    case 'change_type': return t(`Changed “${s.column}” to ${TYPE_LABEL[s.type]}`, `Η «${s.column}» έγινε ${TYPE_LABEL[s.type]}`);
    case 'drop_column': return t(`Deleted column “${s.column}”`, `Διαγραφή στήλης «${s.column}»`);
    case 'filter_rows': return t(`Only rows where “${s.column}” ${OPERATOR_LABEL[s.operator]} ${s.value}`, `Μόνο γραμμές όπου «${s.column}» ${OPERATOR_LABEL[s.operator]} ${s.value}`);
  }
}
