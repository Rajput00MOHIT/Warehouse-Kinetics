import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  WH14_FIN_READ_ROLES,
  WH14_MAX_CSV_ROWS,
  WH14_OP_READ_ROLES,
  Wh14CsvExportQuerySchema,
  Wh14DateRangeQuerySchema,
  type Wh14CsvReportType,
  type Wh14DailyTrendPoint,
  type Wh14FinancialSummary,
  type Wh14InventoryHealth,
  type Wh14OccupancyTrend,
  type Wh14OpenExceptionBucket,
  type Wh14OperationalSummary,
} from '@ops/contracts';
import { Button, StatusBadge, useToast } from '@ops/ui';
import { Download, RefreshCw } from 'lucide-react';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { WarehouseLookup } from '../../components/EntityLookups.js';
import {
  downloadReportCsv,
  getFinancialSummary,
  getInventoryHealth,
  getOccupancyTrend,
  getOpenExceptions,
  getOperationalDailyTrend,
  getOperationalSummary,
} from '../../services/wh14Client.js';

type ReportTab = 'operational' | 'trend' | 'inventory' | 'exceptions' | 'financial';

function utcTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function utcDaysAgoIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

function formatNum(value: number | null | undefined, suffix = ''): string {
  if (value === null || value === undefined) return '—';
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}${suffix}`;
}

export function ReportsWorkspacePage() {
  const { hasAnyRole } = useAuth();
  const { pushToast } = useToast();

  const canReadOperational = hasAnyRole(WH14_OP_READ_ROLES);
  const canReadFinancial = hasAnyRole(WH14_FIN_READ_ROLES);

  const [activeTab, setActiveTab] = useState<ReportTab>(() =>
    canReadOperational ? 'operational' : 'financial',
  );
  const [warehouseId, setWarehouseId] = useState<string>('');
  const [dateFrom, setDateFrom] = useState<string>(() => utcDaysAgoIso(29));
  const [dateTo, setDateTo] = useState<string>(() => utcTodayIso());
  const [csvReportType, setCsvReportType] = useState<Wh14CsvReportType>(() =>
    canReadOperational ? 'operational_daily' : 'financial_statements',
  );

  const [validationError, setValidationError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);

  const [opSummary, setOpSummary] = useState<Wh14OperationalSummary | null>(null);
  const [dailyTrend, setDailyTrend] = useState<Wh14DailyTrendPoint[]>([]);
  const [invHealth, setInvHealth] = useState<Wh14InventoryHealth | null>(null);
  const [occupancy, setOccupancy] = useState<Wh14OccupancyTrend | null>(null);
  const [openExceptions, setOpenExceptions] = useState<Wh14OpenExceptionBucket[]>([]);
  const [finSummary, setFinSummary] = useState<Wh14FinancialSummary | null>(null);

  const loadActiveReport = useCallback(async () => {
    setValidationError(null);
    setFetchError(null);

    const needsDateRange =
      activeTab === 'operational' ||
      activeTab === 'trend' ||
      activeTab === 'inventory' ||
      activeTab === 'financial';

    if (needsDateRange) {
      const parsed = Wh14DateRangeQuerySchema.safeParse({
        warehouseId: warehouseId || undefined,
        dateFrom,
        dateTo,
      });
      if (!parsed.success) {
        setValidationError(parsed.error.issues[0]?.message ?? 'Invalid date range (max 365 days UTC).');
        return;
      }
    }

    setLoading(true);
    try {
      const baseQuery = {
        warehouseId: warehouseId || undefined,
        dateFrom,
        dateTo,
      };
      if (activeTab === 'operational' && canReadOperational) {
        setOpSummary(await getOperationalSummary(baseQuery));
      } else if (activeTab === 'trend' && canReadOperational) {
        setDailyTrend(await getOperationalDailyTrend(baseQuery));
      } else if (activeTab === 'inventory' && canReadOperational) {
        const [health, occ] = await Promise.all([
          getInventoryHealth({ warehouseId: warehouseId || undefined }),
          getOccupancyTrend(baseQuery),
        ]);
        setInvHealth(health);
        setOccupancy(occ);
      } else if (activeTab === 'exceptions' && canReadOperational) {
        setOpenExceptions(await getOpenExceptions({ warehouseId: warehouseId || undefined }));
      } else if (activeTab === 'financial' && canReadFinancial) {
        setFinSummary(await getFinancialSummary(baseQuery));
      }
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : 'Failed to load report.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, canReadFinancial, canReadOperational, dateFrom, dateTo, warehouseId]);

  useEffect(() => {
    void loadActiveReport();
  }, [loadActiveReport]);

  const csvOptions = useMemo(() => {
    const opts: Array<{ value: Wh14CsvReportType; label: string }> = [];
    if (canReadOperational) {
      opts.push(
        { value: 'operational_daily', label: 'Operational Daily Trend' },
        { value: 'inventory_balances', label: 'Current Inventory Balances' },
        { value: 'exceptions', label: 'Open Exceptions Summary' },
      );
    }
    if (canReadFinancial) {
      opts.push({ value: 'financial_statements', label: 'Billing Statements (WH-13)' });
    }
    return opts;
  }, [canReadFinancial, canReadOperational]);

  async function handleExportCsv() {
    setValidationError(null);
    const parsed = Wh14CsvExportQuerySchema.safeParse({
      reportType: csvReportType,
      warehouseId: warehouseId || undefined,
      dateFrom,
      dateTo,
    });
    if (!parsed.success) {
      const msg = parsed.error.issues[0]?.message ?? 'CSV export is limited to 90 days UTC.';
      setValidationError(msg);
      pushToast({ title: 'Export blocked', description: msg, tone: 'danger' });
      return;
    }

    setExporting(true);
    try {
      const filename = await downloadReportCsv(parsed.data);
      pushToast({ title: 'CSV downloaded', description: filename, tone: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'CSV export failed.';
      pushToast({ title: 'Export failed', description: msg, tone: 'danger' });
    } finally {
      setExporting(false);
    }
  }

  return (
    <AppShell
      title="Operational Reporting & Analytics"
      subtitle="Live UTC read-only operational, inventory, exception, and authorized billing analytics"
      breadcrumbs={[{ label: 'Reporting & Analytics' }]}
      workspaceContext="WH-14 Analytics"
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="wh14-csv-type" className="sr-only">
            CSV Report Type
          </label>
          <select
            id="wh14-csv-type"
            aria-label="CSV Report Type"
            value={csvReportType}
            onChange={(e) => setCsvReportType(e.target.value as Wh14CsvReportType)}
            className="h-9 rounded border border-[#CBD3E0] bg-white px-2.5 text-sm text-[#111827] focus:border-[#1B2CC1] focus:outline-none"
          >
            {csvOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExportCsv}
            disabled={exporting || csvOptions.length === 0}
          >
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {exporting ? 'Exporting...' : 'Export CSV'}
          </Button>
          <Button variant="primary" size="sm" onClick={() => void loadActiveReport()} disabled={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      }
    >
      {/* Filter Bar */}
      <section
        aria-label="Report filters"
        className="mb-4 flex flex-wrap items-start gap-4 rounded border border-[#E2E7EF] bg-white p-3"
      >
        <div className="min-w-[220px]">
          <label htmlFor="wh14-warehouse" className="mb-1 block text-xs font-medium text-[#596579]">
            Warehouse Scope
          </label>
          <WarehouseLookup
            id="wh14-warehouse"
            ariaLabel="Warehouse Scope"
            value={warehouseId}
            onChange={setWarehouseId}
            emptyOptionLabel="All Authorized Warehouses"
          />
        </div>

        <div>
          <label htmlFor="wh14-date-from" className="mb-1 block text-xs font-medium text-[#596579]">
            From (UTC)
          </label>
          <input
            id="wh14-date-from"
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="h-9 rounded border border-[#CBD3E0] bg-white px-2.5 text-sm text-[#111827] focus:border-[#1B2CC1] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="wh14-date-to" className="mb-1 block text-xs font-medium text-[#596579]">
            To (UTC)
          </label>
          <input
            id="wh14-date-to"
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="h-9 rounded border border-[#CBD3E0] bg-white px-2.5 text-sm text-[#111827] focus:border-[#1B2CC1] focus:outline-none"
          />
        </div>

        <div className="ml-auto text-xs text-[#596579]">
          Screen limit: <strong>365 days</strong> · Sync CSV: <strong>90 days / {WH14_MAX_CSV_ROWS.toLocaleString()} rows</strong>
        </div>
      </section>

      {/* Report Tabs */}
      <nav aria-label="Report sections" className="mb-4 flex flex-wrap gap-1 border-b border-[#E2E7EF]">
        {canReadOperational && (
          <>
            {(
              [
                ['operational', 'Operational Summary'],
                ['trend', 'Daily Throughput Trend'],
                ['inventory', 'Inventory Health & Occupancy'],
                ['exceptions', 'Open Exceptions'],
              ] as const
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveTab(tabKey)}
                className={`border-b-2 px-3 py-2 text-sm font-medium focus:outline-none ${
                  activeTab === tabKey
                    ? 'border-[#1B2CC1] text-[#1B2CC1]'
                    : 'border-transparent text-[#596579] hover:text-[#111827]'
                }`}
              >
                {label}
              </button>
            ))}
          </>
        )}
        {canReadFinancial && (
          <button
            type="button"
            onClick={() => setActiveTab('financial')}
            className={`border-b-2 px-3 py-2 text-sm font-medium focus:outline-none ${
              activeTab === 'financial'
                ? 'border-[#1B2CC1] text-[#1B2CC1]'
                : 'border-transparent text-[#596579] hover:text-[#111827]'
            }`}
          >
            Financial Analytics
          </button>
        )}
      </nav>

      {validationError && (
        <div role="alert" className="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {validationError}
        </div>
      )}

      {fetchError && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900"
        >
          <span>{fetchError}</span>
          <Button variant="secondary" size="sm" onClick={() => void loadActiveReport()}>
            Retry
          </Button>
        </div>
      )}

      {loading && (
        <div className="rounded border border-[#E2E7EF] bg-white p-6 text-sm text-[#596579]">
          Loading UTC report data...
        </div>
      )}

      {/* Operational Summary */}
      {!loading && activeTab === 'operational' && canReadOperational && opSummary && (
        <div className="space-y-4">
          <div className="rounded border border-[#E2E7EF] bg-white">
            <div className="flex items-center justify-between border-b border-[#E2E7EF] px-4 py-2.5">
              <h2 className="text-sm font-semibold text-[#111827]">
                End-to-End Operational KPIs ({opSummary.dateFrom} to {opSummary.dateTo} UTC)
              </h2>
              <StatusBadge tone="info">Live UTC</StatusBadge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                  <tr>
                    <th className="px-4 py-2">Stage</th>
                    <th className="px-4 py-2">Primary Throughput</th>
                    <th className="px-4 py-2">Quality / Rate</th>
                    <th className="px-4 py-2">Secondary Metric</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7EF]">
                  <tr>
                    <td className="px-4 py-2 font-medium text-[#111827]">Receiving (WH-04)</td>
                    <td className="px-4 py-2">{formatNum(opSummary.receiving.acceptedQtyBase)} accepted units</td>
                    <td className="px-4 py-2">{formatNum(opSummary.receiving.damageRatePercent, '%')} damage rate</td>
                    <td className="px-4 py-2">{opSummary.receiving.completedReceipts} completed receipts</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium text-[#111827]">Putaway (WH-05)</td>
                    <td className="px-4 py-2">{formatNum(opSummary.putaway.placedQtyBase)} placed units</td>
                    <td className="px-4 py-2">{formatNum(opSummary.putaway.avgDockToStockHours, ' hrs')} dock-to-stock</td>
                    <td className="px-4 py-2">{opSummary.putaway.completedTasks} completed tasks</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium text-[#111827]">Inventory Control (WH-06)</td>
                    <td className="px-4 py-2">{opSummary.inventoryControl.approvedCycleCountLines} approved count lines</td>
                    <td className="px-4 py-2">{formatNum(opSummary.inventoryControl.lineAccuracyPercent, '%')} line accuracy</td>
                    <td className="px-4 py-2">{opSummary.inventoryControl.completedCycleCountSessions} sessions</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium text-[#111827]">Movements (WH-07)</td>
                    <td className="px-4 py-2">{formatNum(opSummary.movement.movedQtyBase)} moved units</td>
                    <td className="px-4 py-2">—</td>
                    <td className="px-4 py-2">{opSummary.movement.completedTasks} completed tasks</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium text-[#111827]">Picking (WH-09)</td>
                    <td className="px-4 py-2">{formatNum(opSummary.picking.pickedQtyBase)} picked units</td>
                    <td className="px-4 py-2">{formatNum(opSummary.picking.shortCloseRatePercent, '%')} short-close</td>
                    <td className="px-4 py-2">{opSummary.picking.completedTasks} completed tasks</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium text-[#111827]">Packing (WH-10)</td>
                    <td className="px-4 py-2">{opSummary.packing.sealedPackages} sealed packages</td>
                    <td className="px-4 py-2">—</td>
                    <td className="px-4 py-2">{formatNum(opSummary.packing.packedQtyBase)} packed units</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium text-[#111827]">Outbound & Dispatch (WH-08/11)</td>
                    <td className="px-4 py-2">{opSummary.outbound.dispatchedShipments} dispatched shipments</td>
                    <td className="px-4 py-2">{formatNum(opSummary.outbound.allocationFillRatePercent, '%')} allocation fill</td>
                    <td className="px-4 py-2">{opSummary.outbound.dispatchedPackages} packages</td>
                  </tr>
                  <tr>
                    <td className="px-4 py-2 font-medium text-[#111827]">Returns / RMA (WH-12)</td>
                    <td className="px-4 py-2">{opSummary.returns.returnReceipts} return receipts</td>
                    <td className="px-4 py-2">
                      {Object.entries(opSummary.returns.inspectionsByGrade)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(', ') || 'No graded inspections'}
                    </td>
                    <td className="px-4 py-2">
                      {Object.entries(opSummary.returns.inspectionsByDisposition)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(', ') || '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded border border-[#E2E7EF] bg-white p-4">
            <h3 className="mb-2 text-sm font-semibold text-[#111827]">Order-to-Ship Cycle Time by Priority</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                  <tr>
                    <th className="px-3 py-2">Priority</th>
                    <th className="px-3 py-2">Dispatched Orders</th>
                    <th className="px-3 py-2">Avg Order-to-Ship (Hours)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7EF]">
                  {opSummary.outbound.orderToShipByPriority.map((row) => (
                    <tr key={row.priority}>
                      <td className="px-3 py-1.5 capitalize">{row.priority}</td>
                      <td className="px-3 py-1.5">{row.shippedOrders}</td>
                      <td className="px-3 py-1.5">{formatNum(row.avgHours, ' hrs')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-[#596579]">
              v1 scope note: True Order SLA On-Time % and Inventory Financial Valuation (COGS) are not available in v1.
            </p>
          </div>
        </div>
      )}

      {/* Daily Trend */}
      {!loading && activeTab === 'trend' && canReadOperational && (
        <div className="rounded border border-[#E2E7EF] bg-white">
          <div className="border-b border-[#E2E7EF] px-4 py-2.5">
            <h2 className="text-sm font-semibold text-[#111827]">Daily Operational Throughput (UTC)</h2>
          </div>
          {dailyTrend.length === 0 ? (
            <div className="p-6 text-sm text-[#596579]">
              No completed operational activity found for the selected UTC date range.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                  <tr>
                    <th className="px-4 py-2">Date (UTC)</th>
                    <th className="px-4 py-2">Received Units</th>
                    <th className="px-4 py-2">Putaway Units</th>
                    <th className="px-4 py-2">Picked Units</th>
                    <th className="px-4 py-2">Packed Packages</th>
                    <th className="px-4 py-2">Dispatched Shipments</th>
                    <th className="px-4 py-2">Return Receipts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7EF]">
                  {dailyTrend.map((pt) => (
                    <tr key={pt.dateUtc}>
                      <td className="px-4 py-2 font-mono text-xs">{pt.dateUtc}</td>
                      <td className="px-4 py-2">{formatNum(pt.receivedQtyBase)}</td>
                      <td className="px-4 py-2">{formatNum(pt.putawayQtyBase)}</td>
                      <td className="px-4 py-2">{formatNum(pt.pickedQtyBase)}</td>
                      <td className="px-4 py-2">{pt.packedPackages}</td>
                      <td className="px-4 py-2">{pt.dispatchedShipments}</td>
                      <td className="px-4 py-2">{pt.returnReceipts}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Inventory Health & Occupancy */}
      {!loading && activeTab === 'inventory' && canReadOperational && invHealth && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded border border-[#E2E7EF] bg-white p-4">
              <h2 className="mb-2 text-sm font-semibold text-[#111827]">
                Live Stock-State Distribution (On-Hand: {formatNum(invHealth.totalOnHandQtyBase)} · Reserved:{' '}
                {formatNum(invHealth.totalReservedQtyBase)})
              </h2>
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                  <tr>
                    <th className="px-3 py-1.5">State</th>
                    <th className="px-3 py-1.5">On Hand</th>
                    <th className="px-3 py-1.5">Reserved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7EF]">
                  {invHealth.byStockState.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-3 text-[#596579]">
                        No on-hand inventory balances.
                      </td>
                    </tr>
                  ) : (
                    invHealth.byStockState.map((s) => (
                      <tr key={s.stockState}>
                        <td className="px-3 py-1.5 capitalize">{s.stockState}</td>
                        <td className="px-3 py-1.5">{formatNum(s.onHandQtyBase)}</td>
                        <td className="px-3 py-1.5">{formatNum(s.reservedQtyBase)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="rounded border border-[#E2E7EF] bg-white p-4">
              <h2 className="mb-2 text-sm font-semibold text-[#111827]">Physical Weight Utilization</h2>
              <p className="text-sm text-[#111827]">
                Utilization: <strong>{formatNum(invHealth.physicalUtilization.weightUtilizationPercent, '%')}</strong>
              </p>
              <p className="mt-1 text-xs text-[#596579]">
                Occupied: {formatNum(invHealth.physicalUtilization.occupiedWeightKg, ' kg')} / Configured Max:{' '}
                {formatNum(invHealth.physicalUtilization.configuredMaxWeightKg, ' kg')}
              </p>
              <p className="mt-1 text-xs text-[#596579]">
                Location weight coverage: {invHealth.physicalUtilization.locationsWithMaxWeight} of{' '}
                {invHealth.physicalUtilization.totalActiveLeafLocations} active leaf locations configured.
              </p>
            </div>
          </div>

          <div className="rounded border border-[#E2E7EF] bg-white p-4">
            <h2 className="mb-1 text-sm font-semibold text-[#111827]">
              Historical Daily Storage Occupancy (WH-13 Snapshots)
            </h2>
            <p className="mb-3 text-xs text-[#596579]">
              Occupancy history begins from WH-13 snapshot activation forward (no historical ledger replay).
            </p>
            {!occupancy || occupancy.points.length === 0 ? (
              <div className="text-sm text-[#596579]">
                No WH-13 storage snapshots recorded in this UTC date range.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                  <tr>
                    <th className="px-3 py-1.5">Snapshot Date (UTC)</th>
                    <th className="px-3 py-1.5">Billable Units</th>
                    <th className="px-3 py-1.5">Billable Bin-Days</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7EF]">
                  {occupancy.points.map((pt) => (
                    <tr key={pt.snapshotDateUtc}>
                      <td className="px-3 py-1.5 font-mono text-xs">{pt.snapshotDateUtc}</td>
                      <td className="px-3 py-1.5">{formatNum(pt.billableUnits)}</td>
                      <td className="px-3 py-1.5">{pt.billableBinDays}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Open Exceptions */}
      {!loading && activeTab === 'exceptions' && canReadOperational && (
        <div className="rounded border border-[#E2E7EF] bg-white">
          <div className="border-b border-[#E2E7EF] px-4 py-2.5">
            <h2 className="text-sm font-semibold text-[#111827]">Open Exceptions & Ageing Profile</h2>
          </div>
          {openExceptions.length === 0 ? (
            <div className="p-6 text-sm text-[#596579]">No open exceptions across WH-04 through WH-12.</div>
          ) : (
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                <tr>
                  <th className="px-4 py-2">Module Stage</th>
                  <th className="px-4 py-2">Total Open</th>
                  <th className="px-4 py-2">&lt; 4 hrs</th>
                  <th className="px-4 py-2">4 – 24 hrs</th>
                  <th className="px-4 py-2">1 – 3 days</th>
                  <th className="px-4 py-2">&gt; 3 days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E7EF]">
                {openExceptions.map((row) => (
                  <tr key={row.moduleStage}>
                    <td className="px-4 py-2 font-medium">{row.moduleStage}</td>
                    <td className="px-4 py-2">{row.openCount}</td>
                    <td className="px-4 py-2">{row.under4Hours}</td>
                    <td className="px-4 py-2">{row.hours4To24}</td>
                    <td className="px-4 py-2">{row.days1To3}</td>
                    <td className="px-4 py-2">{row.over3Days}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Financial Analytics (Strict WH14_FIN_READ_ROLES gate) */}
      {!loading && activeTab === 'financial' && canReadFinancial && finSummary && (
        <div className="space-y-4">
          <div className="rounded border border-[#E2E7EF] bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#111827]">
                WH-13 Billing Statements Summary ({finSummary.dateFrom} to {finSummary.dateTo} UTC)
              </h2>
              <StatusBadge tone="info">Finance Restricted</StatusBadge>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
              <div className="rounded border border-[#E2E7EF] p-3">
                <div className="text-xs text-[#596579]">Finalized Statements</div>
                <div className="mt-1 text-base font-semibold text-[#111827]">
                  {finSummary.statements.finalizedCount} ({formatNum(finSummary.statements.finalizedTotalAmount)})
                </div>
              </div>
              <div className="rounded border border-[#E2E7EF] p-3">
                <div className="text-xs text-[#596579]">Draft Statements</div>
                <div className="mt-1 text-base font-semibold text-[#111827]">
                  {finSummary.statements.draftCount} ({formatNum(finSummary.statements.draftTotalAmount)})
                </div>
              </div>
              <div className="rounded border border-[#E2E7EF] p-3">
                <div className="text-xs text-[#596579]">Tax Total</div>
                <div className="mt-1 text-base font-semibold text-[#111827]">
                  {formatNum(finSummary.statements.taxTotalAmount)}
                </div>
              </div>
              <div className="rounded border border-[#E2E7EF] p-3">
                <div className="text-xs text-[#596579]">Held Missing Rate Events</div>
                <div className="mt-1 text-base font-semibold text-[#111827]">
                  {finSummary.billableEvents.heldMissingRateCount} ({formatNum(finSummary.billableEvents.heldMissingRateQty)} qty)
                </div>
              </div>
            </div>

            <div className="mt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase text-[#596579]">By Charge Category</h3>
              {finSummary.statements.byChargeCategory.length === 0 ? (
                <p className="text-sm text-[#596579]">No billed statement lines in this period.</p>
              ) : (
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                    <tr>
                      <th className="px-3 py-1.5">Category</th>
                      <th className="px-3 py-1.5">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E7EF]">
                    {finSummary.statements.byChargeCategory.map((c) => (
                      <tr key={c.chargeCategory}>
                        <td className="px-3 py-1.5 capitalize">{c.chargeCategory}</td>
                        <td className="px-3 py-1.5">{formatNum(c.lineAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
