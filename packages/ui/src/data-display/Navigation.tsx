import { Fragment } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '../utils/cn.js';

export interface TabItem {
  id: string;
  label: string;
}

export function Tabs({
  items,
  activeId,
  onChange,
}: {
  items: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="ops-tabs-list" role="tablist">
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn('ops-tab', active && 'ops-tab--active')}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Breadcrumb" className="ops-breadcrumbs">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <Fragment key={item.label}>
            {idx > 0 ? <ChevronRight size={12} aria-hidden="true" /> : null}
            {isLast || !item.href ? (
              <span className="ops-breadcrumb-current" aria-current={isLast ? 'page' : undefined}>
                {item.label}
              </span>
            ) : (
              <a href={item.href} className="ops-breadcrumb-link">
                {item.label}
              </a>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
