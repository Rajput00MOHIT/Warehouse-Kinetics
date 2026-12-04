import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Image as ImageIcon,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import {
  DAMAGE_APPROVE_ROLES,
  DAMAGE_EXECUTE_ROLES,
  DAMAGE_INSPECT_ROLES,
  DAMAGE_REPORT_ROLES,
  type AddDamageEvidenceInput,
  type ApproveDispositionInput,
  type DamageCategory,
  type DamageConditionGrade,
  type DamageEvidenceType,
  type DamageIncident,
  type DamageSeverity,
  type DamageSourceWorkflow,
  type DamageStatus,
  type DamageSummary,
  type DispositionType,
  type ExecuteDispositionInput,
  type InspectDamageInput,
  type PaginationMeta,
  type ReportDamageInput,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  DataTable,
  Drawer,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ClientLookup, ProductLookup, WarehouseLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  addDamageEvidence,
  approveDamageDisposition,
  cancelDamageIncident,
  executeDamageDisposition,
  getDamageIncident,
  getDamageSummary,
  inspectDamageIncident,
  listDamageIncidents,
  reportDamageIncident,
} from '../../services/damageClient.js';

// ---------------------------------------------------------------------------
// Helpers & Label Mappings
// ---------------------------------------------------------------------------

const CATEGORY_OPTIONS: Array<{ value: DamageCategory; label: string }> = [
  { value: 'packaging_crush', label: 'Packaging Crush / Carton Damage' },
  { value: 'handling_accident', label: 'Handling Accident (Drop / Impact)' },
  { value: 'equipment_impact', label: 'Equipment Impact (Forklift / MHE)' },
  { value: 'water_environmental', label: 'Water / Moisture / Environmental' },
  { value: 'inbound_transit', label: 'Inbound Transit Damage' },
  { value: 'expired_spoiled', label: 'Expired / Perished' },
  { value: 'manufacturing_defect', label: 'Manufacturing Defect' },
  { value: 'infestation_contamination', label: 'Infestation / Contamination' },
  { value: 'other', label: 'Other Operational Exception' },
];

const SEVERITY_OPTIONS: Array<{ value: DamageSeverity; label: string }> = [
  { value: 'minor', label: 'Minor (Superficial packaging only)' },
  { value: 'moderate', label: 'Moderate (Internal repack/rework required)' },
  { value: 'severe', label: 'Severe (Structural product damage)' },
  { value: 'total_loss', label: 'Total Loss (Unsalvageable scrap)' },
];

const WORKFLOW_OPTIONS: Array<{ value: DamageSourceWorkflow; label: string }> = [
  { value: 'storage', label: 'Storage / Putaway Location' },
  { value: 'receiving', label: 'Inbound Receiving / Dock' },
  { value: 'picking', label: 'Picking Execution' },
  { value: 'packing', label: 'Packing / Cartinization' },
  { value: 'internal_movement', label: 'Internal Movement / Replenishment' },
  { value: 'equipment_incident', label: 'Equipment Incident' },
  { value: 'customer_return', label: 'Customer Return / RMA' },
  { value: 'cycle_count', label: 'Cycle Count / Audit' },
  { value: 'other', label: 'Other Location' },
];

const CONDITION_GRADE_OPTIONS: Array<{ value: DamageConditionGrade; label: string }> = [
  { value: 'grade_a_minor', label: 'Grade A — Minor (Sellable with minor repack)' },
  { value: 'grade_b_reworkable', label: 'Grade B — Reworkable (Requires repair/relabel)' },
  { value: 'grade_c_damaged', label: 'Grade C — Damaged (Return to vendor eligible)' },
  { value: 'grade_d_scrap', label: 'Grade D — Scrap (Unsalvageable, write-off)' },
];

const DISPOSITION_OPTIONS: Array<{ value: DispositionType; label: string }> = [
  { value: 'return_to_stock', label: 'Return to Stock (Restock to Available)' },
  { value: 'repair_refurbish', label: 'Repair & Refurbish (Move to Blocked Rework)' },
  { value: 'supplier_return', label: 'Supplier Return (RTV / Vendor Claim)' },
  { value: 'scrap_dispose', label: 'Scrap & Dispose (Permanent Write-Off)' },
  { value: 'reclassify_grade', label: 'Reclassify Grade' },
];

function getStatusTone(status: DamageStatus): StatusTone {
  switch (status) {
    case 'reported':
      return 'neutral';
    case 'inspecting':
      return 'info';
    case 'pending_approval':
      return 'warning';
    case 'approved':
      return 'success';
    case 'rejected':
      return 'danger';
    case 'dispositioned':
      return 'success';
    case 'cancelled':
      return 'neutral';
    default:
      return 'neutral';
  }
}

function getSeverityTone(sev: DamageSeverity): StatusTone {
  switch (sev) {
    case 'minor':
      return 'info';
    case 'moderate':
      return 'warning';
    case 'severe':
    case 'total_loss':
      return 'danger';
    default:
      return 'neutral';
  }
}

function formatCategoryLabel(cat: DamageCategory): string {
  const match = CATEGORY_OPTIONS.find((o) => o.value === cat);
  return match ? (match.label.split(' (')[0] ?? cat) : cat;
}

export function DamageWorkspacePage() {
  const { user, hasAnyRole } = useAuth();
  const { pushToast } = useToast();

  const canReport = hasAnyRole(DAMAGE_REPORT_ROLES);
  const canInspect = hasAnyRole(DAMAGE_INSPECT_ROLES);
  const canApprove = hasAnyRole(DAMAGE_APPROVE_ROLES);
  const canExecute = hasAnyRole(DAMAGE_EXECUTE_ROLES);

  // Filters & State
  const [activeTab, setActiveTab] = useState<'incidents' | 'quarantine'>('incidents');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [severityFilter, setSeverityFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const pageSize = 25;

  // Data
  const [summary, setSummary] = useState<DamageSummary | null>(null);
  const [incidents, setIncidents] = useState<DamageIncident[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 25,
    totalItems: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Active / Selected Incident for View/Action
  const [activeIncidentId, setActiveIncidentId] = useState<string | null>(null);
  const [activeIncident, setActiveIncident] = useState<DamageIncident | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);

  // Action Drawers
  const [isReportDrawerOpen, setIsReportDrawerOpen] = useState<boolean>(false);
  const [isInspectDrawerOpen, setIsInspectDrawerOpen] = useState<boolean>(false);
  const [isApproveDrawerOpen, setIsApproveDrawerOpen] = useState<boolean>(false);
  const [isExecuteDrawerOpen, setIsExecuteDrawerOpen] = useState<boolean>(false);
  const [isEvidenceDrawerOpen, setIsEvidenceDrawerOpen] = useState<boolean>(false);
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState<boolean>(false);

  // Form States
  const [reportForm, setReportForm] = useState<{
    warehouseId: string;
    clientId: string;
    productId: string;
    locationId: string;
    sourceWorkflow: DamageSourceWorkflow;
    damageCategory: DamageCategory;
    damageSeverity: DamageSeverity;
    qtyDamagedBase: number;
    batchNumber: string;
    serialNumber: string;
    reasonDescription: string;
    estimatedLossAmount: number;
    evidenceUrl: string;
    evidenceCaption: string;
  }>({
    warehouseId: '',
    clientId: '',
    productId: '',
    locationId: '',
    sourceWorkflow: 'storage',
    damageCategory: 'packaging_crush',
    damageSeverity: 'moderate',
    qtyDamagedBase: 1,
    batchNumber: '',
    serialNumber: '',
    reasonDescription: '',
    estimatedLossAmount: 0,
    evidenceUrl: '',
    evidenceCaption: '',
  });

  const [inspectForm, setInspectForm] = useState<{
    conditionGrade: DamageConditionGrade;
    recommendedDisposition: DispositionType;
    inspectionNotes: string;
  }>({
    conditionGrade: 'grade_b_reworkable',
    recommendedDisposition: 'return_to_stock',
    inspectionNotes: '',
  });

  const [approveForm, setApproveForm] = useState<{
    decision: 'approved' | 'rejected';
    approvedDisposition: DispositionType;
    approvalNotes: string;
  }>({
    decision: 'approved',
    approvedDisposition: 'return_to_stock',
    approvalNotes: '',
  });

  const [executeForm, setExecuteForm] = useState<{
    targetLocationId: string;
    dispositionNotes: string;
  }>({
    targetLocationId: '',
    dispositionNotes: '',
  });

  const [evidenceForm, setEvidenceForm] = useState<{
    evidenceType: DamageEvidenceType;
    fileName: string;
    fileUrl: string;
    caption: string;
  }>({
    evidenceType: 'photo',
    fileName: '',
    fileUrl: '',
    caption: '',
  });

  const [cancelNotes, setCancelNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Load Summary & List
  const loadData = useCallback(async () => {
    try {
      const [sum, incRes] = await Promise.all([
        getDamageSummary(selectedWarehouseId || undefined),
        listDamageIncidents({
          warehouseId: selectedWarehouseId || undefined,
          status: (statusFilter || undefined) as DamageStatus | undefined,
          damageCategory: (categoryFilter || undefined) as DamageCategory | undefined,
          damageSeverity: (severityFilter || undefined) as DamageSeverity | undefined,
          search: searchQuery.trim() || undefined,
          page,
          pageSize,
        }),
      ]);

      setSummary(sum);
      setIncidents(incRes.items);
      if (incRes.pagination) {
        setPagination(incRes.pagination);
      }
    } catch (err: unknown) {
      pushToast({
        title: 'Failed to load damage incidents',
        description: (err instanceof Error ? err.message : undefined) ?? 'An error occurred while fetching damage data.',
        tone: 'danger',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [selectedWarehouseId, statusFilter, categoryFilter, severityFilter, searchQuery, page, pushToast]);

  useEffect(() => {
    setIsLoading(true);
    void loadData();
  }, [loadData]);

  // Load Incident Detail
  const loadIncidentDetail = useCallback(async (id: string) => {
    setIsLoadingDetail(true);
    try {
      const res = await getDamageIncident(id);
      setActiveIncident(res);
      // Pre-fill inspect and approve forms
      if (res.conditionGrade) {
        setInspectForm({
          conditionGrade: res.conditionGrade,
          recommendedDisposition: res.recommendedDisposition ?? 'return_to_stock',
          inspectionNotes: res.inspectionNotes ?? '',
        });
      }
      if (res.recommendedDisposition) {
        setApproveForm((prev) => ({
          ...prev,
          approvedDisposition: res.approvedDisposition ?? res.recommendedDisposition ?? 'return_to_stock',
        }));
      }
    } catch (err: unknown) {
      pushToast({
        title: 'Failed to load incident detail',
        description: (err instanceof Error ? err.message : undefined) ?? 'An error occurred while fetching details.',
        tone: 'danger',
      });
      setActiveIncident(null);
      setActiveIncidentId(null);
    } finally {
      setIsLoadingDetail(false);
    }
  }, [pushToast]);

  const handleOpenDetail = (id: string) => {
    setActiveIncidentId(id);
    void loadIncidentDetail(id);
  };

  const handleRefresh = () => {
    setIsRefreshing(true);
    void loadData();
    if (activeIncidentId) {
      void loadIncidentDetail(activeIncidentId);
    }
  };

  // Report Damage Submit
  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reportForm.warehouseId || !reportForm.clientId || !reportForm.productId || !reportForm.locationId) {
      pushToast({
        title: 'Validation Error',
        description: 'Warehouse, Client, Product, and Location are mandatory.',
        tone: 'danger',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const input: ReportDamageInput = {
        warehouseId: reportForm.warehouseId,
        clientId: reportForm.clientId,
        productId: reportForm.productId,
        locationId: reportForm.locationId,
        sourceWorkflow: reportForm.sourceWorkflow,
        damageCategory: reportForm.damageCategory,
        damageSeverity: reportForm.damageSeverity,
        qtyDamagedBase: Number(reportForm.qtyDamagedBase),
        batchNumber: reportForm.batchNumber.trim() || undefined,
        serialNumber: reportForm.serialNumber.trim() || undefined,
        reasonDescription: reportForm.reasonDescription.trim(),
        estimatedLossAmount: reportForm.estimatedLossAmount > 0 ? Number(reportForm.estimatedLossAmount) : undefined,
        evidence: reportForm.evidenceUrl.trim()
          ? [
              {
                evidenceType: 'photo',
                fileName: 'initial_damage_photo.jpg',
                fileUrl: reportForm.evidenceUrl.trim(),
                caption: reportForm.evidenceCaption.trim() || 'Initial intake photograph',
              },
            ]
          : undefined,
      };

      const created = await reportDamageIncident(input);
      pushToast({
        title: 'Damage Incident Reported',
        description: `Incident ${created.incidentNumber} created. Stock isolated into quarantine.`,
        tone: 'success',
      });

      setIsReportDrawerOpen(false);
      setReportForm({
        warehouseId: '',
        clientId: '',
        productId: '',
        locationId: '',
        sourceWorkflow: 'storage',
        damageCategory: 'packaging_crush',
        damageSeverity: 'moderate',
        qtyDamagedBase: 1,
        batchNumber: '',
        serialNumber: '',
        reasonDescription: '',
        estimatedLossAmount: 0,
        evidenceUrl: '',
        evidenceCaption: '',
      });
      void loadData();
      handleOpenDetail(created.id);
    } catch (err: unknown) {
      pushToast({
        title: 'Reporting Failed',
        description: (err instanceof Error ? err.message : undefined) ?? 'Could not report damage incident.',
        tone: 'danger',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Inspect Submit
  const handleInspectSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeIncident) return;

    setIsSubmitting(true);
    try {
      const input: InspectDamageInput = {
        conditionGrade: inspectForm.conditionGrade,
        recommendedDisposition: inspectForm.recommendedDisposition,
        inspectionNotes: inspectForm.inspectionNotes.trim(),
        version: activeIncident.version,
      };

      const updated = await inspectDamageIncident(activeIncident.id, input);
      pushToast({
        title: 'Inspection Completed',
        description: `Incident ${updated.incidentNumber} is now pending supervisor disposition approval.`,
        tone: 'success',
      });

      setIsInspectDrawerOpen(false);
      setActiveIncident(updated);
      void loadData();
    } catch (err: unknown) {
      pushToast({
        title: 'Inspection Submission Failed',
        description: (err instanceof Error ? err.message : undefined) ?? 'Could not record inspection.',
        tone: 'danger',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Approve Submit
  const handleApproveSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeIncident) return;

    setIsSubmitting(true);
    try {
      const input: ApproveDispositionInput = {
        decision: approveForm.decision,
        approvedDisposition: approveForm.decision === 'approved' ? approveForm.approvedDisposition : undefined,
        approvalNotes: approveForm.approvalNotes.trim(),
        version: activeIncident.version,
      };

      const updated = await approveDamageDisposition(activeIncident.id, input);
      pushToast({
        title: approveForm.decision === 'approved' ? 'Disposition Approved' : 'Disposition Rejected',
        description: `Incident ${updated.incidentNumber} approval status updated.`,
        tone: 'success',
      });

      setIsApproveDrawerOpen(false);
      setActiveIncident(updated);
      void loadData();
    } catch (err: unknown) {
      pushToast({
        title: 'Approval Failed',
        description: (err instanceof Error ? err.message : undefined) ?? 'Could not approve disposition.',
        tone: 'danger',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Execute Submit
  const handleExecuteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeIncident) return;

    setIsSubmitting(true);
    try {
      const input: ExecuteDispositionInput = {
        targetLocationId: executeForm.targetLocationId.trim() || undefined,
        dispositionNotes: executeForm.dispositionNotes.trim() || undefined,
        version: activeIncident.version,
      };

      const updated = await executeDamageDisposition(activeIncident.id, input);
      pushToast({
        title: 'Disposition Executed',
        description: `Inventory updated according to approved disposition (${updated.approvedDisposition}).`,
        tone: 'success',
      });

      setIsExecuteDrawerOpen(false);
      setActiveIncident(updated);
      void loadData();
    } catch (err: unknown) {
      pushToast({
        title: 'Execution Failed',
        description: (err instanceof Error ? err.message : undefined) ?? 'Could not execute disposition.',
        tone: 'danger',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Add Evidence Submit
  const handleEvidenceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeIncident || !evidenceForm.fileName.trim() || !evidenceForm.fileUrl.trim()) return;

    setIsSubmitting(true);
    try {
      const input: AddDamageEvidenceInput = {
        evidenceType: evidenceForm.evidenceType,
        fileName: evidenceForm.fileName.trim(),
        fileUrl: evidenceForm.fileUrl.trim(),
        caption: evidenceForm.caption.trim() || undefined,
      };

      await addDamageEvidence(activeIncident.id, input);
      pushToast({
        title: 'Evidence Attached',
        description: 'New supporting evidence linked to incident.',
        tone: 'success',
      });

      setIsEvidenceDrawerOpen(false);
      setEvidenceForm({ evidenceType: 'photo', fileName: '', fileUrl: '', caption: '' });
      void loadIncidentDetail(activeIncident.id);
    } catch (err: unknown) {
      pushToast({
        title: 'Evidence Upload Failed',
        description: (err instanceof Error ? err.message : undefined) ?? 'Could not link evidence.',
        tone: 'danger',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Cancel Submit
  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeIncident || !cancelNotes.trim()) return;

    setIsSubmitting(true);
    try {
      const updated = await cancelDamageIncident(activeIncident.id, cancelNotes.trim(), activeIncident.version);
      pushToast({
        title: 'Incident Cancelled',
        description: `Incident cancelled. Quarantined stock was returned to available balance.`,
        tone: 'info',
      });

      setIsCancelConfirmOpen(false);
      setCancelNotes('');
      setActiveIncident(updated);
      void loadData();
    } catch (err: unknown) {
      pushToast({
        title: 'Cancellation Failed',
        description: (err instanceof Error ? err.message : undefined) ?? 'Could not cancel incident.',
        tone: 'danger',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Non-self approval check for current logged-in user
  const isReporterOrInspector =
    Boolean(activeIncident && user && (user.id === activeIncident.reportedBy || user.id === activeIncident.inspectedBy));

  // Incident Columns Definition
  const columns: ColumnDef<DamageIncident>[] = [
    {
      key: 'incidentNumber',
      header: 'Incident #',
      render: (row: DamageIncident) => (
        <button
          type="button"
          onClick={() => handleOpenDetail(row.id)}
          className="link-button"
          style={{
            fontWeight: 600,
            color: 'var(--color-primary-600)',
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          {row.incidentNumber}
        </button>
      ),
    },
    {
      key: 'reported',
      header: 'Reported',
      render: (row: DamageIncident) => (
        <div>
          <div style={{ fontSize: 'var(--text-sm)', fontWeight: 500 }}>
            {new Date(row.reportedAt).toLocaleDateString()}
          </div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            by {row.reportedByName || 'Operator'}
          </div>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Product / SKU',
      render: (row: DamageIncident) => (
        <div>
          <span style={{ fontWeight: 600, fontFamily: 'monospace', fontSize: 'var(--text-xs)' }}>
            {row.skuCode || 'SKU'}
          </span>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            {row.productName || '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Location',
      render: (row: DamageIncident) => (
        <span style={{ fontFamily: 'monospace', fontSize: 'var(--text-xs)', background: 'var(--color-neutral-100)', padding: '2px 6px', borderRadius: '4px' }}>
          {row.locationCode || 'Location'}
        </span>
      ),
    },
    {
      key: 'qty',
      header: 'Damaged Qty',
      render: (row: DamageIncident) => (
        <span style={{ fontWeight: 600 }}>
          {row.qtyDamagedBase} {row.baseUom || 'unit'}
        </span>
      ),
    },
    {
      key: 'category',
      header: 'Category & Severity',
      render: (row: DamageIncident) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 500 }}>
            {formatCategoryLabel(row.damageCategory)}
          </span>
          <StatusBadge tone={getSeverityTone(row.damageSeverity)} withDot={false}>
            {row.damageSeverity.toUpperCase()}
          </StatusBadge>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row: DamageIncident) => (
        <StatusBadge tone={getStatusTone(row.status)} withDot={true}>
          {row.status.replace(/_/g, ' ').toUpperCase()}
        </StatusBadge>
      ),
    },
    {
      key: 'disposition',
      header: 'Disposition',
      render: (row: DamageIncident) => {
        const disp = row.approvedDisposition ?? row.recommendedDisposition;
        return disp ? (
          <span style={{ fontSize: 'var(--text-xs)', textTransform: 'capitalize', fontWeight: 500 }}>
            {disp.replace(/_/g, ' ')}
          </span>
        ) : (
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>Pending QA</span>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row: DamageIncident) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => handleOpenDetail(row.id)}
        >
          View
        </Button>
      ),
    },
  ];

  // Quarantined Inventory View Filter
  const quarantinedIncidents = incidents.filter(
    (i) => i.status !== 'dispositioned' && i.status !== 'cancelled',
  );

  return (
    <AppShell
      title="Damage & Disposition Management"
      subtitle="Quarantine damaged inventory, execute QA inspection, enforce independent approval, and process stock dispositions."
      workspaceContext="WH-DAMAGE"
      breadcrumbs={[
        { label: 'Operations Dashboard', href: '/dashboard' },
        { label: 'Damage & Disposition' },
      ]}
      headerActions={
        <div style={{ display: 'flex', gap: '8px' }}>
          <Button
            variant="secondary"
            onClick={handleRefresh}
            loading={isRefreshing}
          >
            Refresh
          </Button>
          {canReport && (
            <Button
              variant="primary"
              onClick={() => setIsReportDrawerOpen(true)}
            >
              Report Damage
            </Button>
          )}
        </div>
      }
    >
      {/* 1. Summary KPI Metric Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: '12px',
          marginBottom: '20px',
        }}
      >
        <Card>
          <CardBody>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                TOTAL INCIDENTS
              </span>
              <AlertTriangle size={16} style={{ color: 'var(--color-primary-500)' }} />
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '8px' }}>
              {summary?.totalIncidents ?? 0}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                PENDING INSPECTION
              </span>
              <Clock size={16} style={{ color: 'var(--color-warning-500)' }} />
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '8px', color: 'var(--color-warning-600)' }}>
              {summary?.pendingInspection ?? 0}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                PENDING APPROVAL
              </span>
              <ShieldAlert size={16} style={{ color: 'var(--color-danger-500)' }} />
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '8px', color: 'var(--color-danger-600)' }}>
              {summary?.pendingApproval ?? 0}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                APPROVED READY
              </span>
              <CheckCircle2 size={16} style={{ color: 'var(--color-success-500)' }} />
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '8px', color: 'var(--color-success-600)' }}>
              {summary?.approvedReady ?? 0}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                QUARANTINED STOCK
              </span>
              <Layers size={16} style={{ color: 'var(--color-info-500)' }} />
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '8px' }}>
              {summary?.totalQuarantinedQty ?? 0}
              <span style={{ fontSize: 'var(--text-xs)', fontWeight: 400, marginLeft: '4px' }}>units</span>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                ESTIMATED LOSS
              </span>
              <span style={{ fontWeight: 600, color: 'var(--color-text-secondary)' }}>$</span>
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, marginTop: '8px' }}>
              ${summary?.totalEstimatedLoss?.toLocaleString() ?? 0}
            </div>
          </CardBody>
        </Card>
      </div>

      {/* 2. Workspace Tabs & Filter Bar */}
      <Tabs
        items={[
          { id: 'incidents', label: `Damage Incidents (${pagination.totalItems})` },
          { id: 'quarantine', label: `Quarantine Inventory (${quarantinedIncidents.length})` },
        ]}
        activeId={activeTab}
        onChange={(tabId) => setActiveTab(tabId as 'incidents' | 'quarantine')}
      />

      <div style={{ marginTop: '16px', marginBottom: '16px' }}>
        <Card>
          <CardBody>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 200px', minWidth: '180px' }}>
              <FormField id="dmg-filter-wh" label="Warehouse Scope">
                <WarehouseLookup
                  id="dmg-wh-lookup"
                  value={selectedWarehouseId}
                  onChange={(val) => {
                    setSelectedWarehouseId(val);
                    setPage(1);
                  }}
                  emptyOptionLabel="All Authorized Warehouses"
                />
              </FormField>
            </div>

            <div style={{ flex: '1 1 180px', minWidth: '160px' }}>
              <FormField id="dmg-filter-status" label="Status">
                <Select
                  id="dmg-status-select"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: 'All Statuses' },
                    { value: 'reported', label: 'Reported' },
                    { value: 'inspecting', label: 'Inspecting' },
                    { value: 'pending_approval', label: 'Pending Approval' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'rejected', label: 'Rejected' },
                    { value: 'dispositioned', label: 'Dispositioned' },
                    { value: 'cancelled', label: 'Cancelled' },
                  ]}
                />
              </FormField>
            </div>

            <div style={{ flex: '1 1 180px', minWidth: '160px' }}>
              <FormField id="dmg-filter-cat" label="Category">
                <Select
                  id="dmg-cat-select"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  options={[{ value: '', label: 'All Categories' }, ...CATEGORY_OPTIONS]}
                />
              </FormField>
            </div>

            <div style={{ flex: '1 1 180px', minWidth: '160px' }}>
              <FormField id="dmg-filter-sev" label="Severity">
                <Select
                  id="dmg-sev-select"
                  value={severityFilter}
                  onChange={(e) => {
                    setSeverityFilter(e.target.value);
                    setPage(1);
                  }}
                  options={[{ value: '', label: 'All Severities' }, ...SEVERITY_OPTIONS]}
                />
              </FormField>
            </div>

            <div style={{ flex: '2 1 220px', minWidth: '200px' }}>
              <FormField id="dmg-filter-search" label="Search">
                <Input
                  id="dmg-search-input"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search incident #, SKU, location..."
                />
              </FormField>
            </div>
          </div>
        </CardBody>
      </Card>
    </div>

      {/* 3. Incidents / Quarantine Table */}
      {isLoading ? (
        <LoadingState message="Loading damage incidents..." />
      ) : activeTab === 'incidents' ? (
        incidents.length === 0 ? (
          canReport ? (
            <EmptyState
              title="No damage incidents found"
              description="There are currently no recorded damage incidents matching your filters."
              actionLabel="Report New Damage"
              onAction={() => setIsReportDrawerOpen(true)}
            />
          ) : (
            <EmptyState
              title="No damage incidents found"
              description="There are currently no recorded damage incidents matching your filters."
            />
          )
        ) : (
          <>
            <DataTable
              columns={columns}
              rows={incidents}
              getRowKey={(row) => row.id}
            />
            <div style={{ marginTop: '16px' }}>
              <Pagination
                page={pagination.page}
                totalPages={pagination.totalPages}
                onPageChange={(p) => setPage(p)}
                totalItems={pagination.totalItems}
              />
            </div>
          </>
        )
      ) : (
        quarantinedIncidents.length === 0 ? (
          <EmptyState
            title="No inventory in quarantine"
            description="No damage incidents currently hold inventory in quarantined status."
          />
        ) : (
          <DataTable
            columns={columns}
            rows={quarantinedIncidents}
            getRowKey={(row) => row.id}
          />
        )
      )}

      {/* ------------------------------------------------------------------- */}
      {/* 4. Incident Detail & Workflow Drawer */}
      {/* ------------------------------------------------------------------- */}
      <Drawer
        open={Boolean(activeIncidentId)}
        onClose={() => {
          setActiveIncidentId(null);
          setActiveIncident(null);
        }}
        title={activeIncident ? `Incident ${activeIncident.incidentNumber}` : 'Incident Details'}
      >
        {isLoadingDetail || !activeIncident ? (
          <LoadingState message="Loading incident details..." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Top Status Header */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '12px 16px',
                background: 'var(--color-neutral-50)',
                borderRadius: '8px',
                border: '1px solid var(--color-border)',
              }}
            >
              <div>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  LIFECYCLE STATUS
                </span>
                <div style={{ marginTop: '4px' }}>
                  <StatusBadge tone={getStatusTone(activeIncident.status)}>
                    {activeIncident.status.replace(/_/g, ' ').toUpperCase()}
                  </StatusBadge>
                </div>
              </div>

              <div>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  SEVERITY
                </span>
                <div style={{ marginTop: '4px' }}>
                  <StatusBadge tone={getSeverityTone(activeIncident.damageSeverity)}>
                    {activeIncident.damageSeverity.toUpperCase()}
                  </StatusBadge>
                </div>
              </div>

              <div>
                <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                  ESTIMATED LOSS
                </span>
                <div style={{ fontWeight: 700, fontSize: 'var(--text-md)', marginTop: '4px' }}>
                  ${activeIncident.estimatedLossAmount?.toLocaleString() ?? '0'}
                </div>
              </div>
            </div>

            {/* Quick Action Buttons Bar */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {activeIncident.status === 'reported' && canInspect && (
                <Button
                  variant="primary"
                  onClick={() => setIsInspectDrawerOpen(true)}
                >
                  Perform Inspection
                </Button>
              )}

              {activeIncident.status === 'pending_approval' && canApprove && (
                <Button
                  variant="primary"
                  onClick={() => setIsApproveDrawerOpen(true)}
                >
                  Review & Approve
                </Button>
              )}

              {activeIncident.status === 'approved' && canExecute && (
                <Button
                  variant="primary"
                  onClick={() => setIsExecuteDrawerOpen(true)}
                >
                  Execute Disposition
                </Button>
              )}

              {canReport && activeIncident.status !== 'dispositioned' && activeIncident.status !== 'cancelled' && (
                <Button
                  variant="secondary"
                  onClick={() => setIsEvidenceDrawerOpen(true)}
                >
                  Add Evidence
                </Button>
              )}

              {canApprove && activeIncident.status !== 'dispositioned' && activeIncident.status !== 'cancelled' && (
                <Button
                  variant="danger"
                  onClick={() => setIsCancelConfirmOpen(true)}
                >
                  Cancel Incident
                </Button>
              )}
            </div>

            {/* Primary Incident Metadata */}
            <Card>
              <CardBody>
                <h4 style={{ margin: '0 0 12px 0', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  Incident Information
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: 'var(--text-sm)' }}>
                  <div>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Warehouse:</span>
                    <div style={{ fontWeight: 500 }}>{activeIncident.warehouseCode || activeIncident.warehouseId}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Client:</span>
                    <div style={{ fontWeight: 500 }}>{activeIncident.clientName || activeIncident.clientCode || '—'}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Product SKU:</span>
                    <div style={{ fontWeight: 600, fontFamily: 'monospace' }}>{activeIncident.skuCode}</div>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                      {activeIncident.productName}
                    </div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Damaged Quantity:</span>
                    <div style={{ fontWeight: 700, color: 'var(--color-danger-600)' }}>
                      {activeIncident.qtyDamagedBase} {activeIncident.baseUom || 'unit'}
                    </div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Source Location:</span>
                    <div style={{ fontFamily: 'monospace', fontWeight: 500 }}>{activeIncident.locationCode}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Source Workflow:</span>
                    <div style={{ textTransform: 'capitalize' }}>{activeIncident.sourceWorkflow.replace(/_/g, ' ')}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Reported By:</span>
                    <div>{activeIncident.reportedByName || 'Operator'}</div>
                  </div>
                  <div>
                    <span style={{ color: 'var(--color-text-secondary)' }}>Reported At:</span>
                    <div>{new Date(activeIncident.reportedAt).toLocaleString()}</div>
                  </div>
                </div>

                <div style={{ marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--color-border)' }}>
                  <span style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                    REASON & DAMAGE DESCRIPTION
                  </span>
                  <p style={{ margin: '4px 0 0 0', fontSize: 'var(--text-sm)' }}>
                    {activeIncident.reasonDescription}
                  </p>
                </div>
              </CardBody>
            </Card>

            {/* Quality Assessment Card */}
            <Card>
              <CardBody>
                <h4 style={{ margin: '0 0 12px 0', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  Quality Assessment & Grading
                </h4>
                {activeIncident.conditionGrade ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: 'var(--text-sm)' }}>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Condition Grade:</span>
                      <div style={{ fontWeight: 600 }}>{activeIncident.conditionGrade.replace(/_/g, ' ').toUpperCase()}</div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Recommended Disposition:</span>
                      <div style={{ fontWeight: 600, color: 'var(--color-primary-600)' }}>
                        {activeIncident.recommendedDisposition?.replace(/_/g, ' ').toUpperCase()}
                      </div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Inspected By:</span>
                      <div>{activeIncident.inspectedByName || 'QA Inspector'}</div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Inspected At:</span>
                      <div>{activeIncident.inspectedAt ? new Date(activeIncident.inspectedAt).toLocaleString() : '—'}</div>
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Inspection Notes:</span>
                      <p style={{ margin: '4px 0 0 0' }}>{activeIncident.inspectionNotes || 'None'}</p>
                    </div>
                  </div>
                ) : (
                  <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: 0 }}>
                    No quality inspection has been recorded yet.
                  </p>
                )}
              </CardBody>
            </Card>

            {/* Disposition Approval Card */}
            <Card>
              <CardBody>
                <h4 style={{ margin: '0 0 12px 0', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  Supervisor Disposition Approval
                </h4>
                {activeIncident.approvalStatus ? (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: 'var(--text-sm)' }}>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Decision:</span>
                      <div style={{ fontWeight: 600 }}>
                        <StatusBadge tone={activeIncident.approvalStatus === 'approved' ? 'success' : 'danger'}>
                          {activeIncident.approvalStatus.toUpperCase()}
                        </StatusBadge>
                      </div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Approved Disposition:</span>
                      <div style={{ fontWeight: 600 }}>
                        {activeIncident.approvedDisposition?.replace(/_/g, ' ').toUpperCase() || '—'}
                      </div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Approved By:</span>
                      <div>{activeIncident.approvedByName || 'Supervisor'}</div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Approved At:</span>
                      <div>{activeIncident.approvedAt ? new Date(activeIncident.approvedAt).toLocaleString() : '—'}</div>
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Supervisor Notes:</span>
                      <p style={{ margin: '4px 0 0 0' }}>{activeIncident.approvalNotes || 'None'}</p>
                    </div>
                  </div>
                ) : (
                  <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: 0 }}>
                    Pending inspection completion before disposition approval.
                  </p>
                )}
              </CardBody>
            </Card>

            {/* Disposition Execution Card (if completed) */}
            {activeIncident.status === 'dispositioned' && (
              <Card>
                <CardBody>
                  <h4 style={{ margin: '0 0 12px 0', fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--color-success-600)' }}>
                    Disposition Execution (Ledger Completed)
                  </h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', fontSize: 'var(--text-sm)' }}>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Disposition Type:</span>
                      <div style={{ fontWeight: 600 }}>{activeIncident.approvedDisposition?.replace(/_/g, ' ').toUpperCase()}</div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Quantity Executed:</span>
                      <div style={{ fontWeight: 600 }}>{activeIncident.qtyDispositionedBase} {activeIncident.baseUom}</div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Executed By:</span>
                      <div>{activeIncident.dispositionedByName || 'Operator'}</div>
                    </div>
                    <div>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Executed At:</span>
                      <div>{activeIncident.dispositionedAt ? new Date(activeIncident.dispositionedAt).toLocaleString() : '—'}</div>
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      <span style={{ color: 'var(--color-text-secondary)' }}>Ledger Reference Entry ID:</span>
                      <div style={{ fontFamily: 'monospace', fontSize: 'var(--text-xs)' }}>
                        {activeIncident.dispositionLedgerEntryId}
                      </div>
                    </div>
                  </div>
                </CardBody>
              </Card>
            )}

            {/* Evidence Gallery */}
            <Card>
              <CardBody>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <h4 style={{ margin: 0, fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                    Supporting Evidence ({activeIncident.evidence?.length ?? 0})
                  </h4>
                  {canReport && (
                    <Button size="sm" variant="secondary" onClick={() => setIsEvidenceDrawerOpen(true)}>
                      + Attach
                    </Button>
                  )}
                </div>

                {!activeIncident.evidence || activeIncident.evidence.length === 0 ? (
                  <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: 0 }}>
                    No photographic or document evidence attached.
                  </p>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px' }}>
                    {activeIncident.evidence.map((ev) => (
                      <div
                        key={ev.id}
                        style={{
                          border: '1px solid var(--color-border)',
                          borderRadius: '6px',
                          padding: '8px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '6px',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <ImageIcon size={14} style={{ color: 'var(--color-primary-500)' }} />
                          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ev.fileName}
                          </span>
                        </div>
                        {ev.caption && (
                          <span style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
                            {ev.caption}
                          </span>
                        )}
                        <a
                          href={ev.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{
                            fontSize: '11px',
                            color: 'var(--color-primary-600)',
                            textDecoration: 'underline',
                            marginTop: 'auto',
                          }}
                        >
                          View File
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>

            {/* Audit Timeline */}
            <Card>
              <CardBody>
                <h4 style={{ margin: '0 0 12px 0', fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  Audit Timeline & Chain of Custody
                </h4>
                {!activeIncident.timeline || activeIncident.timeline.length === 0 ? (
                  <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', margin: 0 }}>
                    No audit records logged.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {activeIncident.timeline.map((entry) => (
                      <div
                        key={entry.id}
                        style={{
                          display: 'flex',
                          gap: '12px',
                          paddingLeft: '8px',
                          borderLeft: '2px solid var(--color-primary-300)',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, textTransform: 'capitalize' }}>
                            {entry.action.replace(/_/g, ' ')}
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--color-text-secondary)' }}>
                            {new Date(entry.createdAt).toLocaleString()} · {entry.actorName || 'User'} ({entry.actorRole})
                          </div>
                          {entry.notes && (
                            <p style={{ margin: '4px 0 0 0', fontSize: 'var(--text-xs)', color: 'var(--color-text-primary)' }}>
                              {entry.notes}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>
          </div>
        )}
      </Drawer>

      {/* ------------------------------------------------------------------- */}
      {/* 5. Report Damage Drawer */}
      {/* ------------------------------------------------------------------- */}
      <Drawer
        open={isReportDrawerOpen}
        onClose={() => setIsReportDrawerOpen(false)}
        title="Report Damage Incident"
      >
        <form onSubmit={handleReportSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Alert tone="info">
            Reporting damage automatically quarantines the inventory via an authoritative ledger state transfer to prevent picking allocation.
          </Alert>

          <FormField id="dmg-rep-wh" label="Warehouse *" required>
            <WarehouseLookup
              id="dmg-rep-wh-lookup"
              value={reportForm.warehouseId}
              onChange={(val) => setReportForm((p) => ({ ...p, warehouseId: val }))}
              required
            />
          </FormField>

          <FormField id="dmg-rep-cl" label="Client *" required>
            <ClientLookup
              id="dmg-rep-cl-lookup"
              value={reportForm.clientId}
              onChange={(val) => setReportForm((p) => ({ ...p, clientId: val }))}
              required
            />
          </FormField>

          <FormField id="dmg-rep-prod" label="Product / SKU *" required>
            <ProductLookup
              id="dmg-rep-prod-lookup"
              clientId={reportForm.clientId || undefined}
              value={reportForm.productId}
              onChange={(val) => setReportForm((p) => ({ ...p, productId: val }))}
              required
            />
          </FormField>

          <FormField id="dmg-rep-loc" label="Location ID *" required>
            <Input
              id="dmg-rep-loc-input"
              value={reportForm.locationId}
              onChange={(e) => setReportForm((p) => ({ ...p, locationId: e.target.value }))}
              placeholder="e.g. Bin UUID or code"
              required
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <FormField id="dmg-rep-wf" label="Source Workflow *">
              <Select
                id="dmg-rep-wf-select"
                value={reportForm.sourceWorkflow}
                onChange={(e) => setReportForm((p) => ({ ...p, sourceWorkflow: e.target.value as DamageSourceWorkflow }))}
                options={WORKFLOW_OPTIONS}
              />
            </FormField>

            <FormField id="dmg-rep-qty" label="Quantity Damaged *" required>
              <Input
                id="dmg-rep-qty-input"
                type="number"
                min="1"
                value={reportForm.qtyDamagedBase}
                onChange={(e) => setReportForm((p) => ({ ...p, qtyDamagedBase: Number(e.target.value) }))}
                required
              />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <FormField id="dmg-rep-cat" label="Damage Category *">
              <Select
                id="dmg-rep-cat-select"
                value={reportForm.damageCategory}
                onChange={(e) => setReportForm((p) => ({ ...p, damageCategory: e.target.value as DamageCategory }))}
                options={CATEGORY_OPTIONS}
              />
            </FormField>

            <FormField id="dmg-rep-sev" label="Damage Severity *">
              <Select
                id="dmg-rep-sev-select"
                value={reportForm.damageSeverity}
                onChange={(e) => setReportForm((p) => ({ ...p, damageSeverity: e.target.value as DamageSeverity }))}
                options={SEVERITY_OPTIONS}
              />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <FormField id="dmg-rep-batch" label="Batch / Lot # (optional)">
              <Input
                id="dmg-rep-batch-input"
                value={reportForm.batchNumber}
                onChange={(e) => setReportForm((p) => ({ ...p, batchNumber: e.target.value }))}
                placeholder="Batch number"
              />
            </FormField>

            <FormField id="dmg-rep-serial" label="Serial # (optional)">
              <Input
                id="dmg-rep-serial-input"
                value={reportForm.serialNumber}
                onChange={(e) => setReportForm((p) => ({ ...p, serialNumber: e.target.value }))}
                placeholder="Serial number"
              />
            </FormField>
          </div>

          <FormField id="dmg-rep-loss" label="Estimated Loss Amount ($)">
            <Input
              id="dmg-rep-loss-input"
              type="number"
              min="0"
              step="0.01"
              value={reportForm.estimatedLossAmount}
              onChange={(e) => setReportForm((p) => ({ ...p, estimatedLossAmount: Number(e.target.value) }))}
            />
          </FormField>

          <FormField id="dmg-rep-reason" label="Reason & Damage Description *" required>
            <Textarea
              id="dmg-rep-reason-input"
              rows={3}
              value={reportForm.reasonDescription}
              onChange={(e) => setReportForm((p) => ({ ...p, reasonDescription: e.target.value }))}
              placeholder="Describe the cause, visible carton or item condition, and incident circumstances..."
              required
            />
          </FormField>

          <FormField id="dmg-rep-ev" label="Initial Evidence URL (optional)">
            <Input
              id="dmg-rep-ev-input"
              type="url"
              value={reportForm.evidenceUrl}
              onChange={(e) => setReportForm((p) => ({ ...p, evidenceUrl: e.target.value }))}
              placeholder="https://..."
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
            <Button variant="secondary" onClick={() => setIsReportDrawerOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={isSubmitting}>
              Submit & Quarantine Stock
            </Button>
          </div>
        </form>
      </Drawer>

      {/* ------------------------------------------------------------------- */}
      {/* 6. Quality Inspection Drawer */}
      {/* ------------------------------------------------------------------- */}
      <Drawer
        open={isInspectDrawerOpen}
        onClose={() => setIsInspectDrawerOpen(false)}
        title="Quality Assessment & Condition Grading"
      >
        <form onSubmit={handleInspectSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Alert tone="info">
            Inspect the quarantined inventory and assign an authoritative condition grade along with a recommended disposition path.
          </Alert>

          <FormField id="dmg-insp-grade" label="Condition Grade *" required>
            <Select
              id="dmg-insp-grade-select"
              value={inspectForm.conditionGrade}
              onChange={(e) => setInspectForm((p) => ({ ...p, conditionGrade: e.target.value as DamageConditionGrade }))}
              options={CONDITION_GRADE_OPTIONS}
            />
          </FormField>

          <FormField id="dmg-insp-disp" label="Recommended Disposition *" required>
            <Select
              id="dmg-insp-disp-select"
              value={inspectForm.recommendedDisposition}
              onChange={(e) => setInspectForm((p) => ({ ...p, recommendedDisposition: e.target.value as DispositionType }))}
              options={DISPOSITION_OPTIONS}
            />
          </FormField>

          <FormField id="dmg-insp-notes" label="Inspection Notes *" required>
            <Textarea
              id="dmg-insp-notes-input"
              rows={4}
              value={inspectForm.inspectionNotes}
              onChange={(e) => setInspectForm((p) => ({ ...p, inspectionNotes: e.target.value }))}
              placeholder="Record inspection observations, packaging vs product integrity, and reasons for recommendation..."
              required
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
            <Button variant="secondary" onClick={() => setIsInspectDrawerOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={isSubmitting}>
              Submit Inspection
            </Button>
          </div>
        </form>
      </Drawer>

      {/* ------------------------------------------------------------------- */}
      {/* 7. Supervisor Disposition Approval Drawer */}
      {/* ------------------------------------------------------------------- */}
      <Drawer
        open={isApproveDrawerOpen}
        onClose={() => setIsApproveDrawerOpen(false)}
        title="Disposition Review & Approval"
      >
        <form onSubmit={handleApproveSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {isReporterOrInspector && (
            <Alert tone="danger">
              Strict Non-Self Approval Policy: You cannot approve or reject this incident because you reported or inspected it. An independent supervisor must approve.
            </Alert>
          )}

          <Alert tone="warning">
            Approval commits the inventory disposition path. Once approved, warehouse controllers can execute the stock transfer or write-off.
          </Alert>

          <FormField id="dmg-app-dec" label="Approval Decision *" required>
            <Select
              id="dmg-app-dec-select"
              value={approveForm.decision}
              onChange={(e) => setApproveForm((p) => ({ ...p, decision: e.target.value as 'approved' | 'rejected' }))}
              options={[
                { value: 'approved', label: 'Approve Disposition' },
                { value: 'rejected', label: 'Reject / Send Back for Re-inspection' },
              ]}
              disabled={isReporterOrInspector}
            />
          </FormField>

          {approveForm.decision === 'approved' && (
            <FormField id="dmg-app-disp" label="Approved Disposition *" required>
              <Select
                id="dmg-app-disp-select"
                value={approveForm.approvedDisposition}
                onChange={(e) => setApproveForm((p) => ({ ...p, approvedDisposition: e.target.value as DispositionType }))}
                options={DISPOSITION_OPTIONS}
                disabled={isReporterOrInspector}
              />
            </FormField>
          )}

          <FormField id="dmg-app-notes" label="Supervisor Approval Notes *" required>
            <Textarea
              id="dmg-app-notes-input"
              rows={3}
              value={approveForm.approvalNotes}
              onChange={(e) => setApproveForm((p) => ({ ...p, approvalNotes: e.target.value }))}
              placeholder="Provide justification for approval or rejection..."
              required
              disabled={isReporterOrInspector}
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
            <Button variant="secondary" onClick={() => setIsApproveDrawerOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              type="submit"
              loading={isSubmitting}
              disabled={isReporterOrInspector}
            >
              Confirm Decision
            </Button>
          </div>
        </form>
      </Drawer>

      {/* ------------------------------------------------------------------- */}
      {/* 8. Execute Disposition Drawer */}
      {/* ------------------------------------------------------------------- */}
      <Drawer
        open={isExecuteDrawerOpen}
        onClose={() => setIsExecuteDrawerOpen(false)}
        title="Execute Approved Disposition"
      >
        <form onSubmit={handleExecuteSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Alert tone="info">
            Executing disposition will post the authoritative balance updates and immutable inventory ledger entries for{' '}
            <strong>{activeIncident?.approvedDisposition?.replace(/_/g, ' ').toUpperCase()}</strong>.
          </Alert>

          {(activeIncident?.approvedDisposition === 'return_to_stock' || activeIncident?.approvedDisposition === 'repair_refurbish') && (
            <FormField id="dmg-exec-target" label="Target Location ID (optional override)">
              <Input
                id="dmg-exec-target-input"
                value={executeForm.targetLocationId}
                onChange={(e) => setExecuteForm((p) => ({ ...p, targetLocationId: e.target.value }))}
                placeholder="Leave blank to use original location"
              />
            </FormField>
          )}

          <FormField id="dmg-exec-notes" label="Execution Notes">
            <Textarea
              id="dmg-exec-notes-input"
              rows={3}
              value={executeForm.dispositionNotes}
              onChange={(e) => setExecuteForm((p) => ({ ...p, dispositionNotes: e.target.value }))}
              placeholder="Record execution details, bin placement, or waste bin tag..."
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
            <Button variant="secondary" onClick={() => setIsExecuteDrawerOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={isSubmitting}>
              Confirm Execution
            </Button>
          </div>
        </form>
      </Drawer>

      {/* ------------------------------------------------------------------- */}
      {/* 9. Add Supporting Evidence Drawer */}
      {/* ------------------------------------------------------------------- */}
      <Drawer
        open={isEvidenceDrawerOpen}
        onClose={() => setIsEvidenceDrawerOpen(false)}
        title="Attach Evidence"
      >
        <form onSubmit={handleEvidenceSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <FormField id="dmg-ev-type" label="Evidence Type *">
            <Select
              id="dmg-ev-type-select"
              value={evidenceForm.evidenceType}
              onChange={(e) => setEvidenceForm((p) => ({ ...p, evidenceType: e.target.value as DamageEvidenceType }))}
              options={[
                { value: 'photo', label: 'Photograph' },
                { value: 'document', label: 'Document / Bill of Lading' },
                { value: 'inspection_report', label: 'QA Inspection Report' },
                { value: 'vendor_claim', label: 'Vendor Claim Form' },
              ]}
            />
          </FormField>

          <FormField id="dmg-ev-file" label="File Name *" required>
            <Input
              id="dmg-ev-file-input"
              value={evidenceForm.fileName}
              onChange={(e) => setEvidenceForm((p) => ({ ...p, fileName: e.target.value }))}
              placeholder="e.g. carton_damage_top.jpg"
              required
            />
          </FormField>

          <FormField id="dmg-ev-url" label="File URL *" required>
            <Input
              id="dmg-ev-url-input"
              type="url"
              value={evidenceForm.fileUrl}
              onChange={(e) => setEvidenceForm((p) => ({ ...p, fileUrl: e.target.value }))}
              placeholder="https://..."
              required
            />
          </FormField>

          <FormField id="dmg-ev-caption" label="Caption / Description">
            <Input
              id="dmg-ev-caption-input"
              value={evidenceForm.caption}
              onChange={(e) => setEvidenceForm((p) => ({ ...p, caption: e.target.value }))}
              placeholder="Optional notes or description"
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
            <Button variant="secondary" onClick={() => setIsEvidenceDrawerOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={isSubmitting}>
              Attach Evidence
            </Button>
          </div>
        </form>
      </Drawer>

      {/* ------------------------------------------------------------------- */}
      {/* 10. Cancel Incident Confirm Drawer */}
      {/* ------------------------------------------------------------------- */}
      <Drawer
        open={isCancelConfirmOpen}
        onClose={() => setIsCancelConfirmOpen(false)}
        title="Cancel Damage Incident"
      >
        <form onSubmit={handleCancelSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Alert tone="warning">
            Cancelling this incident will reverse the quarantine hold and restore the quarantined inventory back to the available stock balance on the original location.
          </Alert>

          <FormField id="dmg-can-notes" label="Cancellation Reason *" required>
            <Textarea
              id="dmg-can-notes-input"
              rows={3}
              value={cancelNotes}
              onChange={(e) => setCancelNotes(e.target.value)}
              placeholder="Explain why this incident is being cancelled..."
              required
            />
          </FormField>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
            <Button variant="secondary" onClick={() => setIsCancelConfirmOpen(false)}>
              Close
            </Button>
            <Button variant="danger" type="submit" loading={isSubmitting}>
              Confirm Cancellation
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
