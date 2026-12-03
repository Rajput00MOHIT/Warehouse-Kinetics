import type { ReactNode } from 'react';
import { cn } from '../utils/cn.js';
import { Button } from '../primitives/Button.js';
import { EmptyState, ErrorState, LoadingState } from '../feedback/Feedback.js';

export interface ColumnDef<TRow> {
  key: string;
  header: string;
  numeric?: boolean;
  render: (row: TRow) => ReactNode;
}

export interface DataTableProps<TRow> {
  columns: ColumnDef<TRow>[];
  rows: TRow[];
  getRowKey: (row: TRow) => string;
  density?: 'default' | 'compact';
  loading?: boolean;
  error?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  onRetry?: () => void;
}

export function DataTable<TRow>({
  columns,
  rows,
  getRowKey,
  density = 'default',
  loading = false,
  error,
  emptyTitle = 'No records available',
  emptyDescription = 'There are no items matching the current criteria.',
  onRetry,
}: DataTableProps<TRow>) {
  if (loading) {
    return <LoadingState />;
  }
  if (error) {
    return <ErrorState description={error} {...(onRetry ? { onAction: onRetry } : {})} />;
  }
  if (rows.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="ops-table-wrap">
      <table className={cn('ops-table', density === 'compact' && 'ops-table--compact')}>
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} className={col.numeric ? 'ops-table-numeric' : undefined}>
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={getRowKey(row)}>
              {columns.map((col) => (
                <td key={col.key} className={col.numeric ? 'ops-table-numeric' : undefined}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface PaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
}

export function Pagination({ page, totalPages, totalItems, onPageChange }: PaginationProps) {
  return (
    <div className="ops-pagination">
      <span>
        Page {page} of {Math.max(totalPages, 1)} ({totalItems} items)
      </span>
      <div className="ops-pagination-controls">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
