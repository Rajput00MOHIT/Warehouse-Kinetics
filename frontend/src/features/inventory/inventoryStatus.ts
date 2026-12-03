import type {
  AdjustmentStatus,
  CycleCountLineStatus,
  CycleCountStatus,
  InventoryMovementType,
  ReconciliationType,
  StockState,
} from '@ops/contracts';
import type { StatusTone } from '@ops/ui';

export const STOCK_STATE_TONE: Record<StockState, StatusTone> = {
  available: 'success',
  quarantined: 'warning',
  blocked: 'danger',
  damaged: 'danger',
};

export const STOCK_STATE_LABEL: Record<StockState, string> = {
  available: 'Available',
  quarantined: 'Quarantined',
  blocked: 'Blocked',
  damaged: 'Damaged',
};

export const MOVEMENT_TYPE_LABEL: Record<InventoryMovementType, string> = {
  putaway_receipt: 'Putaway Receipt',
  state_transfer_out: 'State Transfer Out',
  state_transfer_in: 'State Transfer In',
  adjustment_in: 'Adjustment (+)',
  adjustment_out: 'Adjustment (-)',
  cycle_count_variance_in: 'Cycle Count (+)',
  cycle_count_variance_out: 'Cycle Count (-)',
  reconciliation_adjustment: 'Reconciliation',
  reversal: 'Reversal',
  internal_transfer_out: 'Internal Transfer Out',
  internal_transfer_in: 'Internal Transfer In',
  replenishment_out: 'Replenishment Out',
  replenishment_in: 'Replenishment In',
  pick_out: 'Pick Out',
  return_receipt: 'Return Receipt',
  return_rtv_out: 'Return RTV Out',
  return_scrap_out: 'Return Scrap Out',
};

export const ADJUSTMENT_STATUS_TONE: Record<AdjustmentStatus, StatusTone> = {
  pending_approval: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'neutral',
};

export const ADJUSTMENT_STATUS_LABEL: Record<AdjustmentStatus, string> = {
  pending_approval: 'Pending Approval',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

export const CYCLE_COUNT_STATUS_TONE: Record<CycleCountStatus, StatusTone> = {
  draft: 'neutral',
  in_progress: 'info',
  pending_review: 'warning',
  completed: 'success',
  cancelled: 'danger',
};

export const CYCLE_COUNT_STATUS_LABEL: Record<CycleCountStatus, string> = {
  draft: 'Draft',
  in_progress: 'In Progress',
  pending_review: 'Pending Review',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const CYCLE_COUNT_LINE_STATUS_TONE: Record<CycleCountLineStatus, StatusTone> = {
  pending: 'neutral',
  counted: 'info',
  recount_requested: 'warning',
  approved: 'success',
  rejected: 'danger',
};

export const CYCLE_COUNT_LINE_STATUS_LABEL: Record<CycleCountLineStatus, string> = {
  pending: 'Pending Count',
  counted: 'Counted',
  recount_requested: 'Recount Requested',
  approved: 'Approved',
  rejected: 'Rejected',
};

export const RECONCILIATION_TYPE_LABEL: Record<ReconciliationType, string> = {
  shortfall_writeoff: 'Shortfall Write-Off',
  damaged_writeoff: 'Damaged Write-Off',
  placement_recovery: 'Placement Recovery',
  manual_reconciliation: 'Manual Reconciliation',
};

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}
