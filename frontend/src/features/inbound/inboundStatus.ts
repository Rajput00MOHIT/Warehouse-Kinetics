import type {
  DiscrepancyResolutionStatus,
  InboundLineStatus,
  InboundStatus,
  PutawayHandoffStatus,
  ReceiptStatus,
} from '@ops/contracts';
import type { StatusTone } from '@ops/ui';

export const INBOUND_STATUS_TONE: Record<InboundStatus, StatusTone> = {
  draft: 'neutral',
  expected: 'info',
  arrived: 'info',
  receiving: 'warning',
  partially_received: 'warning',
  closed_short: 'warning',
  completed: 'success',
  cancelled: 'danger',
};

export const INBOUND_STATUS_LABEL: Record<InboundStatus, string> = {
  draft: 'Draft',
  expected: 'Expected',
  arrived: 'Arrived',
  receiving: 'Receiving',
  partially_received: 'Partially Received',
  closed_short: 'Closed Short',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const INBOUND_LINE_STATUS_TONE: Record<InboundLineStatus, StatusTone> = {
  open: 'neutral',
  partially_received: 'warning',
  received: 'success',
  closed_short: 'warning',
};

export const RECEIPT_STATUS_TONE: Record<ReceiptStatus, StatusTone> = {
  in_progress: 'info',
  pending_approval: 'warning',
  completed: 'success',
  cancelled: 'danger',
};

export const RECEIPT_STATUS_LABEL: Record<ReceiptStatus, string> = {
  in_progress: 'In Progress',
  pending_approval: 'Pending Approval',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const DISCREPANCY_STATUS_TONE: Record<DiscrepancyResolutionStatus, StatusTone> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

export const PUTAWAY_HANDOFF_TONE: Record<PutawayHandoffStatus, StatusTone> = {
  none: 'neutral',
  awaiting_putaway: 'info',
  putaway_completed: 'success',
};

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}
