import type {
  OrderAllocationStatus,
  OutboundOrderLineStatus,
  OutboundOrderPriority,
  OutboundOrderStatus,
} from '@ops/contracts';
import type { StatusTone } from '@ops/ui';

export const ORDER_STATUS_TONE: Record<OutboundOrderStatus, StatusTone> = {
  draft: 'neutral',
  confirmed: 'info',
  allocated: 'success',
  partially_allocated: 'warning',
  backordered: 'danger',
  released_to_picking: 'success',
  cancelled: 'neutral',
};

export const ORDER_LINE_STATUS_TONE: Record<OutboundOrderLineStatus, StatusTone> = {
  open: 'neutral',
  allocated: 'success',
  partially_allocated: 'warning',
  backordered: 'danger',
  released: 'success',
  cancelled: 'neutral',
};

export const ALLOCATION_STATUS_TONE: Record<OrderAllocationStatus, StatusTone> = {
  reserved: 'info',
  unreserved: 'neutral',
  released_to_picking: 'success',
  partially_picked: 'warning',
  picked: 'success',
  short_closed: 'danger',
};

export const PRIORITY_TONE: Record<OutboundOrderPriority, StatusTone> = {
  normal: 'neutral',
  high: 'warning',
  urgent: 'danger',
};

export function formatStatusLabel(status: string): string {
  return status
    .split('_')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}
