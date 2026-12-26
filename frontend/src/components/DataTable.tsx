import { useState } from 'react';
import { api } from '../services/client';
import type { Column, Dataset, Row, Scope } from '../services/types';
import { formatCell, formatNumber } from '../lib/format';
import { useQuery } from '../lib/useQuery';
import { t } from '../lib/i18n';
import { Loadable } from './ui';

export function Table({ columns, rows, extra }: { columns: Column[]; rows: Row[]; extra?: { header: string; cell: (i: number) => string } }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label={t('Data table', 'Πίνακας δεδομένων')}>
      <table>
        <thead><tr>
          {extra && <th className="num">{extra.header}</th>}
          {columns.map((c) => <th key={c.name} className={c.type === 'number' ? 'num' : undefined}>{c.name}</th>)}
        </tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {extra && <td className="num">{extra.cell(i)}</td>}
              {columns.map((c) => <td key={c.name} className={c.type === 'number' ? 'num' : undefined}>{formatCell(r[c.name], c.type)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const PAGE_SIZE = 25;

/** Δώσε key που αλλάζει με τα φίλτρα, ώστε να ξεκινά ξανά από την πρώτη σελίδα. */
export function RowsTable({ dataset, scope }: { dataset: Dataset; scope: Scope }) {
  const [page, setPage] = useState(1);
  const q = useQuery((s) => api.rows(dataset.id, scope, page, PAGE_SIZE, s), [dataset.id, scope, page]);
  return (
    <Loadable query={q}>
      {(d) => {
        const pages = Math.max(1, Math.ceil(d.total / PAGE_SIZE));
        if (!d.total) return <p className="empty">{t('No rows match the filters.', 'Καμία γραμμή δεν ταιριάζει με τα φίλτρα.')}</p>;
        return (
          <>
            <Table columns={dataset.columns} rows={d.items} />
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2.5">
              <span className="mr-auto text-[.88rem] text-muted">{formatNumber(d.total)} {d.total === 1 ? t('row', 'γραμμή') : t('rows', 'γραμμές')} · {t('page', 'σελίδα')} {page} {t('of', 'από')} {formatNumber(pages)}</span>
              <button type="button" className="btn btn-small" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('Previous', 'Προηγούμενη')}</button>
              <button type="button" className="btn btn-small" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('Next', 'Επόμενη')}</button>
            </div>
          </>
        );
      }}
    </Loadable>
  );
}
