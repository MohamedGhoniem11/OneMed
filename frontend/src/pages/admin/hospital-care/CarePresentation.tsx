import type { ReactNode } from 'react';
import { ApiError } from '../../../api/client';
import { Badge, Empty, Field, Skeleton } from '../../../components/ui';
import { AdminProblem } from '../shared';
import type { CareDepartment, AgeBand } from './care-api';
import type { CareCopy } from './care-copy';

export function ageLabel(value: AgeBand | null, copy: CareCopy, locale: string): ReactNode {
  if (value == null || value === 'unknown') return copy.none;
  const number = new Intl.NumberFormat(locale, { useGrouping: false });
  return <bdi dir="ltr">{value.replace(/\d+/g, int => number.format(Number(int)))}</bdi>;
}

export function careDate(value: string | null, copy: CareCopy, locale: string): ReactNode {
  if (value == null || !Number.isFinite(Date.parse(value))) return copy.none;
  return <time dateTime={value}>{new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone: 'UTC'}).format(new Date(value))}</time>;
}

export const viewLabel = (copy: CareCopy, name: string | null) => name ? copy.view + ': ' + name : copy.view;
export function deptLabel(dept: CareDepartment, arabic: boolean) {
  return arabic ? dept.nameAr || dept.name : dept.name;
}

export function DepartmentField({copy, entries, arabic, value, onChange, disabled, emptyLabel}: {
  copy: CareCopy; entries: CareDepartment[]; arabic: boolean; value: string; onChange: (value: string) => void;
  disabled?: boolean; emptyLabel: string;
}) {
  return <Field label={copy.department}>
    <select className="input" value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value="">{emptyLabel}</option>
      {entries.map(row => <option key={row.id} dir="auto" value={row.id}>{deptLabel(row, arabic)}</option>)}
    </select>
  </Field>;
}

export function listStatus(copy: CareCopy, status: 'active' | 'inactive' | 'enrolled' | 'in_care') {
  return <Badge tone={status === 'active' || status === 'enrolled' ? 'green' : status === 'inactive' ? 'gray' : 'blue'}>{copy[status]}</Badge>;
}

export function Details({items}: {items: {label: string; value: ReactNode}[]}) {
  return <dl className="hospital-care-details">
    {items.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
  </dl>;
}

type CellRow = { key: string; cells: ReactNode[] };
export function CareList({headers, rows, label, copy, hasMore, busy, failed, denied, empty, error, more, retry, locale, protectSmall = false}: {
  headers: string[]; rows: CellRow[] | null; label: string; copy: CareCopy; hasMore: boolean; busy: boolean;
  failed: boolean; denied: boolean; empty: string; error: string; more: () => void; retry: () => void; locale: string; protectSmall?: boolean;
}) {
  return <section className="admin-panel hospital-care-list" aria-label={label} aria-busy={busy || undefined}>
    {failed && <AdminProblem message={denied ? copy.accessChanged : error} onRetry={retry}/>}
    {!rows && busy && <div role="status"><span className="sr-only">{copy.loading}</span><Skeleton table/></div>}
    {rows && <p className="hospital-care-count hint" role="status">{copy.rowCount}: {
      protectSmall && rows.length < 5 ? copy.notShown : <bdi>{new Intl.NumberFormat(locale).format(rows.length)}</bdi>
    }</p>}
    {rows && !busy && !failed && !rows.length && <Empty message={empty}/>}
    {!!rows?.length && <table className="tbl hospital-care-table" aria-label={label} role="table">
      <thead role="rowgroup"><tr role="row">{headers.map(header => <th role="columnheader" key={header} scope="col">{header}</th>)}</tr></thead>
      <tbody role="rowgroup">{rows.map(row => <tr key={row.key} role="row">
        {row.cells.map((cell, index) => <td key={headers[index]} role="cell">
          <span className="hospital-care-mobile-label" aria-hidden="true">{headers[index]}</span>{cell}
        </td>)}
      </tr>)}</tbody>
    </table>}
    {hasMore && <div className="hospital-care-actions"><button type="button" className="btn outline" onClick={more} disabled={busy}>
      {busy ? copy.loading : copy.more}
    </button></div>}
  </section>;
}

export function careProblem(error: unknown, copy: CareCopy, conflict = copy.overwrite) {
  if (error instanceof ApiError) {
    if ([401, 403, 404].includes(error.status)) return copy.accessChanged;
    if (error.status === 409) return conflict;
    if (error.status === 400) return copy.formInvalid;
  }
  return copy.requestFailed;
}
