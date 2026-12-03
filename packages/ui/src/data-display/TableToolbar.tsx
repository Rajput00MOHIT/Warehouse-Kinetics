import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import { Input } from '../primitives/FormControls.js';
import { cn } from '../utils/cn.js';

export interface TableToolbarProps {
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  filters?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function TableToolbar({
  searchValue = '',
  onSearchChange,
  searchPlaceholder = 'Search records...',
  filters,
  actions,
  className,
}: TableToolbarProps) {
  return (
    <div className={cn('ops-table-toolbar', className)}>
      <div className="ops-table-toolbar-left">
        {onSearchChange ? (
          <div className="ops-table-toolbar-search">
            <Input
              value={searchValue}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              leftIcon={<Search size={14} />}
            />
          </div>
        ) : null}
        {filters ? <div className="ops-table-toolbar-filters">{filters}</div> : null}
      </div>
      {actions ? <div className="ops-table-toolbar-actions">{actions}</div> : null}
    </div>
  );
}
