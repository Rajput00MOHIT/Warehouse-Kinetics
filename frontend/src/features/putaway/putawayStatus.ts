import type {
  PutawayExceptionResolutionStatus,
  PutawayExceptionType,
  PutawayPriority,
  PutawayTaskStatus,
  Wh06PostingStatus,
} from '@ops/contracts';
import type { StatusTone } from '@ops/ui';

export const PUTAWAY_TASK_STATUS_TONE: Record<PutawayTaskStatus, StatusTone> = {
  pending: 'neutral',
  assigned: 'info',
  in_progress: 'info',
  exception_hold: 'warning',
  completed: 'success',
  cancelled: 'danger',
};

export const PUTAWAY_TASK_STATUS_LABEL: Record<PutawayTaskStatus, string> = {
  pending: 'Pending',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  exception_hold: 'Exception Hold',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const PUTAWAY_PRIORITY_TONE: Record<PutawayPriority, StatusTone> = {
  normal: 'neutral',
  high: 'warning',
  urgent: 'danger',
};

export const PUTAWAY_PRIORITY_LABEL: Record<PutawayPriority, string> = {
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

export const PUTAWAY_EXCEPTION_TYPE_LABEL: Record<PutawayExceptionType, string> = {
  shortfall: 'Shortfall',
  damaged_in_staging: 'Damaged in Staging',
  tracking_mismatch: 'Tracking Mismatch',
  destination_blocked: 'Destination Blocked',
};

export const PUTAWAY_EXCEPTION_RESOLUTION_TONE: Record<PutawayExceptionResolutionStatus, StatusTone> =
  {
    pending: 'warning',
    reopened: 'info',
    quarantined: 'warning',
    escalated_to_wh06: 'info',
    rejected: 'danger',
  };

export const PUTAWAY_EXCEPTION_RESOLUTION_LABEL: Record<
  PutawayExceptionResolutionStatus,
  string
> = {
  pending: 'Pending Review',
  reopened: 'Reopened',
  quarantined: 'Quarantined',
  escalated_to_wh06: 'Escalated to WH-06',
  rejected: 'Rejected',
};

export const WH06_POSTING_STATUS_TONE: Record<Wh06PostingStatus, StatusTone> = {
  pending: 'warning',
  posted: 'success',
};

export const WH06_POSTING_STATUS_LABEL: Record<Wh06PostingStatus, string> = {
  pending: 'WH-06 Posting Pending',
  posted: 'WH-06 Posting Confirmed',
};

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}
