import { useId, useState, type ReactNode } from 'react';
import { cn } from '../utils/cn.js';

export interface TooltipProps {
  content: string;
  placement?: 'top' | 'bottom';
  children: ReactNode;
  className?: string;
}

export function Tooltip({ content, placement = 'top', children, className }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const tooltipId = useId();

  return (
    <span
      className={cn('ops-tooltip-wrap', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <span aria-describedby={open ? tooltipId : undefined}>{children}</span>
      {open ? (
        <span
          id={tooltipId}
          role="tooltip"
          className={cn('ops-tooltip', `ops-tooltip--${placement}`)}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
