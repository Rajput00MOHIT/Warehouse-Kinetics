import type { ReactNode } from 'react';
import { cn } from '../utils/cn.js';

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('ops-card', className)}>{children}</section>;
}

export function CardHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="ops-card-header">
      <div>
        <h2 className="ops-card-title">{title}</h2>
        {description ? <p className="ops-card-description">{description}</p> : null}
      </div>
      {actions ? <div>{actions}</div> : null}
    </div>
  );
}

export function CardBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('ops-card-body', className)}>{children}</div>;
}
