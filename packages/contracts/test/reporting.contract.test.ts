import { describe, expect, it } from 'vitest';
import {
  WH14_FIN_READ_ROLES,
  WH14_MAX_CSV_DAYS,
  WH14_MAX_CSV_ROWS,
  WH14_MAX_SCREEN_DAYS,
  WH14_OP_READ_ROLES,
  Wh14CsvExportQuerySchema,
  Wh14DateRangeQuerySchema,
} from '../src/wh14/reporting.contract.js';

describe('WH-14 Reporting Contracts & Guardrails', () => {
  it('enforces OQ-WH14-07 financial RBAC separation', () => {
    expect(WH14_FIN_READ_ROLES).toEqual(['warehouse_admin', 'warehouse_owner', 'finance_manager']);
    expect(WH14_FIN_READ_ROLES).not.toContain('warehouse_manager');
    expect(WH14_FIN_READ_ROLES).not.toContain('viewer');
    expect(WH14_OP_READ_ROLES).toContain('warehouse_manager');
    expect(WH14_OP_READ_ROLES).toContain('viewer');
    expect(WH14_OP_READ_ROLES).not.toContain('picking_operator');
    expect(WH14_OP_READ_ROLES).not.toContain('receiving_operator');
  });

  it('enforces 365-day maximum screen reporting window and valid ordering', () => {
    expect(WH14_MAX_SCREEN_DAYS).toBe(365);

    const valid = Wh14DateRangeQuerySchema.safeParse({
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
    });
    expect(valid.success).toBe(true);

    const tooLong = Wh14DateRangeQuerySchema.safeParse({
      dateFrom: '2025-01-01',
      dateTo: '2026-01-02',
    });
    expect(tooLong.success).toBe(false);

    const reversed = Wh14DateRangeQuerySchema.safeParse({
      dateFrom: '2026-05-10',
      dateTo: '2026-05-01',
    });
    expect(reversed.success).toBe(false);
  });

  it('enforces 90-day maximum synchronous CSV window and 10,000-row cap constant', () => {
    expect(WH14_MAX_CSV_DAYS).toBe(90);
    expect(WH14_MAX_CSV_ROWS).toBe(10_000);

    const validCsv = Wh14CsvExportQuerySchema.safeParse({
      reportType: 'operational_daily',
      dateFrom: '2026-01-01',
      dateTo: '2026-03-31',
    });
    expect(validCsv.success).toBe(true);

    const over90Days = Wh14CsvExportQuerySchema.safeParse({
      reportType: 'operational_daily',
      dateFrom: '2026-01-01',
      dateTo: '2026-04-02',
    });
    expect(over90Days.success).toBe(false);
  });
});
