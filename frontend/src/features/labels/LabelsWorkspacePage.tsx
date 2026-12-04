import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Barcode,
  Boxes,
  Copy,
  Layers,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Wrench,
} from 'lucide-react';
import {
  LABEL_EXECUTE_ROLES,
  LABEL_MANAGE_ROLES,
  type GeneratedLabel,
  type LabelEntityType,
  type LabelFormat,
  type LabelPrintLog,
  type LabelSize,
  type LabelSummary,
  type LabelTemplate,
  type PaginationMeta,
  type ReprintReason,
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
import { useWarehouse } from '../../app/WarehouseContext.js';
import { LocationLookup, ProductLookup, WarehouseLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  createLabelTemplate,
  getLabelSummary,
  listLabelTemplates,
  listPrintHistory,
  previewLabel,
  printLabel,
  reprintLabel,
} from '../../services/labelClient.js';

const ENTITY_TYPE_OPTIONS: Array<{ value: LabelEntityType; label: string }> = [
  { value: 'location', label: 'Warehouse Location (Bin / Rack)' },
  { value: 'product', label: 'Product / SKU' },
  { value: 'package', label: 'Package / Shipping Carton' },
  { value: 'equipment', label: 'Equipment Asset Tag' },
  { value: 'gate_pass', label: 'Gate Entry Vehicle Pass' },
];

const LABEL_SIZE_OPTIONS: Array<{ value: LabelSize; label: string }> = [
  { value: '4x6', label: '4" x 6" (Shipping / Gate)' },
  { value: '4x2', label: '4" x 2" (Standard Bin / SKU / Asset)' },
  { value: '2x1', label: '2" x 1" (Shelf / Compact Barcode)' },
];

const LABEL_FORMAT_OPTIONS: Array<{ value: LabelFormat; label: string }> = [
  { value: 'svg', label: 'Vector SVG (Screen / Inspection)' },
  { value: 'zpl', label: 'ZPL II (Zebra Industrial Printer)' },
  { value: 'html', label: 'HTML (@media print / PDF)' },
];

const REPRINT_REASON_OPTIONS: Array<{ value: ReprintReason; label: string }> = [
  { value: 'damaged_label', label: 'Damaged Label' },
  { value: 'scuffed_barcode', label: 'Scuffed / Unreadable Barcode' },
  { value: 'printer_jam', label: 'Printer Jam' },
  { value: 'packaging_change', label: 'Packaging Change' },
  { value: 'lost_label', label: 'Lost / Detached Label' },
  { value: 'quality_reinspection', label: 'Quality Re-inspection' },
  { value: 'other', label: 'Other Operational Reason' },
];

function getEntityTone(type: LabelEntityType): StatusTone {
  switch (type) {
    case 'location':
      return 'info';
    case 'product':
      return 'success';
    case 'package':
      return 'warning';
    case 'equipment':
      return 'info';
    case 'gate_pass':
      return 'neutral';
    default:
      return 'neutral';
  }
}

export function LabelsWorkspacePage() {
  const { user, hasAnyRole } = useAuth();
  const { selectedWarehouseId } = useWarehouse();
  const { pushToast } = useToast();

  const canManage = hasAnyRole(LABEL_MANAGE_ROLES);
  const canExecute = hasAnyRole(LABEL_EXECUTE_ROLES);

  const [warehouseId, setWarehouseId] = useState<string>(
    user?.warehouseIds?.[0] || selectedWarehouseId || '',
  );

  useEffect(() => {
    if (!warehouseId && selectedWarehouseId) {
      setWarehouseId(selectedWarehouseId);
    }
  }, [warehouseId, selectedWarehouseId]);

  const [activeTab, setActiveTab] = useState<'generator' | 'history' | 'templates'>('generator');
  const [, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Summary Metrics
  const [summary, setSummary] = useState<LabelSummary | null>(null);

  // Generator State
  const [genEntityType, setGenEntityType] = useState<LabelEntityType>('location');
  const [genEntityId, setGenEntityId] = useState<string>('');
  const [genLabelSize, setGenLabelSize] = useState<LabelSize>('4x2');
  const [genFormat, setGenFormat] = useState<LabelFormat>('svg');
  const [genCopies, setGenCopies] = useState<number>(1);
  const [generatedLabel, setGeneratedLabel] = useState<GeneratedLabel | null>(null);

  // History State
  const [historyItems, setHistoryItems] = useState<LabelPrintLog[]>([]);
  const [historyPagination, setHistoryPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 10,
    totalItems: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPreviousPage: false,
  });
  const [historyFilterType, setHistoryFilterType] = useState<string>('');
  const [historyFilterReprint, setHistoryFilterReprint] = useState<boolean | undefined>(undefined);

  // Templates State
  const [templates, setTemplates] = useState<LabelTemplate[]>([]);

  // Drawers
  const [isReprintDrawerOpen, setIsReprintDrawerOpen] = useState<boolean>(false);
  const [reprintTarget, setReprintTarget] = useState<LabelPrintLog | null>(null);
  const [reprintReason, setReprintReason] = useState<ReprintReason>('damaged_label');
  const [reprintCopies, setReprintCopies] = useState<number>(1);

  const [isAddTemplateDrawerOpen, setIsAddTemplateDrawerOpen] = useState<boolean>(false);
  const [newTemplateCode, setNewTemplateCode] = useState<string>('');
  const [newTemplateName, setNewTemplateName] = useState<string>('');
  const [newTemplateEntityType, setNewTemplateEntityType] = useState<LabelEntityType>('location');
  const [newTemplateSize, setNewTemplateSize] = useState<LabelSize>('4x2');
  const [newTemplateFormat, setNewTemplateFormat] = useState<LabelFormat>('zpl');
  const [newTemplateContent, setNewTemplateContent] = useState<string>('^XA\n^FO50,50^FD{{title}}^FS\n^XZ');
  const [newTemplateIsDefault, setNewTemplateIsDefault] = useState<boolean>(false);

  // 1. Load Data
  const loadWorkspaceData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [sumRes, templRes] = await Promise.all([
        getLabelSummary(warehouseId || undefined),
        listLabelTemplates({ ...(warehouseId ? { warehouseId } : {}), isActive: true }),
      ]);

      setSummary(sumRes);
      setTemplates(templRes);
    } catch (err: unknown) {
      console.error('Failed to load label workspace data:', err);
      setError((err instanceof Error ? err.message : undefined) || 'Failed to load label data');
      pushToast({
        tone: 'danger',
        title: 'Loading Error',
        description: (err instanceof Error ? err.message : undefined) || 'Failed to load labels and printing data',
      });
    } finally {
      setLoading(false);
    }
  }, [warehouseId, pushToast]);

  const loadHistoryData = useCallback(async (page = 1) => {
    try {
      const res = await listPrintHistory({
        warehouseId: warehouseId || undefined,
        page,
        pageSize: 10,
        entityType: (historyFilterType as LabelEntityType) || undefined,
        isReprint: historyFilterReprint,
      });
      setHistoryItems(res.items);
      setHistoryPagination(res.pagination);
    } catch (err: unknown) {
      console.error('Failed to load print history:', err);
      pushToast({
        tone: 'danger',
        title: 'Error',
        description: (err instanceof Error ? err.message : undefined) || 'Failed to load print history',
      });
    }
  }, [warehouseId, historyFilterType, historyFilterReprint, pushToast]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (activeTab === 'history') {
      loadHistoryData(1);
    }
  }, [activeTab, loadHistoryData]);

  // 2. Generator Actions
  const handlePreviewLabel = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!warehouseId) {
      pushToast({ tone: 'warning', title: 'Warehouse Required', description: 'Please select a warehouse first' });
      return;
    }
    if (!genEntityId.trim()) {
      pushToast({ tone: 'warning', title: 'Input Required', description: 'Please enter an Entity ID, Code, or Reference' });
      return;
    }

    try {
      setActionLoading(true);
      const res = await previewLabel({
        warehouseId,
        entityType: genEntityType,
        entityId: genEntityId.trim(),
        labelSize: genLabelSize,
        format: genFormat,
        copies: genCopies,
      });
      setGeneratedLabel(res);
      pushToast({ tone: 'success', title: 'Label Generated', description: `Preview ready for ${res.title}` });
    } catch (err: unknown) {
      console.error('Failed to preview label:', err);
      pushToast({ tone: 'danger', title: 'Preview Failed', description: (err instanceof Error ? err.message : undefined) || 'Entity not found or invalid format' });
    } finally {
      setActionLoading(false);
    }
  };

  const handlePrintLabel = async () => {
    if (!warehouseId) {
      pushToast({ tone: 'warning', title: 'Warehouse Required', description: 'Please select a warehouse first' });
      return;
    }
    if (!genEntityId.trim()) {
      pushToast({ tone: 'warning', title: 'Input Required', description: 'Please enter an Entity ID or Code' });
      return;
    }

    try {
      setActionLoading(true);
      const res = await printLabel({
        warehouseId,
        entityType: genEntityType,
        entityId: genEntityId.trim(),
        labelSize: genLabelSize,
        format: genFormat,
        copies: genCopies,
        isReprint: false,
      });

      setGeneratedLabel(res.label);
      pushToast({
        tone: 'success',
        title: 'Label Printed',
        description: `Successfully logged print job for ${res.printLog.entityReference} (${res.printLog.copies} copies)`,
      });

      // If browser printable format, trigger print window
      if (res.label.htmlPayload && genFormat === 'html') {
        const printWin = window.open('', '_blank');
        if (printWin) {
          printWin.document.write(res.label.htmlPayload);
          printWin.document.close();
          printWin.focus();
          printWin.print();
        }
      }

      loadWorkspaceData();
      if (activeTab === 'history') {
        loadHistoryData(1);
      }
    } catch (err: unknown) {
      console.error('Failed to print label:', err);
      pushToast({ tone: 'danger', title: 'Print Failed', description: (err instanceof Error ? err.message : undefined) || 'Printing failed' });
    } finally {
      setActionLoading(false);
    }
  };

  // 3. Reprint Actions
  const handleOpenReprintDrawer = (log: LabelPrintLog) => {
    setReprintTarget(log);
    setReprintReason('damaged_label');
    setReprintCopies(log.copies || 1);
    setIsReprintDrawerOpen(true);
  };

  const handleExecuteReprint = async (e: FormEvent) => {
    e.preventDefault();
    if (!reprintTarget) return;

    try {
      setActionLoading(true);
      const res = await reprintLabel(reprintTarget.id, {
        reprintReason,
        copies: reprintCopies,
      });

      pushToast({
        tone: 'success',
        title: 'Reprint Executed',
        description: `Successfully recorded reprint for ${res.printLog.entityReference} (Reason: ${reprintReason})`,
      });

      setIsReprintDrawerOpen(false);
      setReprintTarget(null);
      loadWorkspaceData();
      loadHistoryData(historyPagination.page);
    } catch (err: unknown) {
      console.error('Reprint failed:', err);
      pushToast({ tone: 'danger', title: 'Reprint Failed', description: (err instanceof Error ? err.message : undefined) || 'Failed to reprint label' });
    } finally {
      setActionLoading(false);
    }
  };

  // 4. Create Template Action
  const handleCreateTemplate = async (e: FormEvent) => {
    e.preventDefault();
    if (!warehouseId) {
      pushToast({ tone: 'warning', title: 'Warehouse Required', description: 'Please select a warehouse first' });
      return;
    }
    if (!newTemplateCode.trim() || !newTemplateName.trim()) {
      pushToast({ tone: 'warning', title: 'Required Fields', description: 'Template code and name are required' });
      return;
    }

    try {
      setActionLoading(true);
      await createLabelTemplate({
        warehouseId,
        code: newTemplateCode.trim().toUpperCase(),
        name: newTemplateName.trim(),
        entityType: newTemplateEntityType,
        labelSize: newTemplateSize,
        format: newTemplateFormat,
        contentTemplate: newTemplateContent,
        isDefault: newTemplateIsDefault,
      });

      pushToast({
        tone: 'success',
        title: 'Template Created',
        description: `Template ${newTemplateCode} saved successfully`,
      });

      setIsAddTemplateDrawerOpen(false);
      setNewTemplateCode('');
      setNewTemplateName('');
      loadWorkspaceData();
    } catch (err: unknown) {
      console.error('Failed to create template:', err);
      pushToast({ tone: 'danger', title: 'Creation Failed', description: (err instanceof Error ? err.message : undefined) || 'Failed to create template' });
    } finally {
      setActionLoading(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    pushToast({ tone: 'info', title: 'Copied', description: 'Copied to clipboard' });
  };

  // Table Columns
  const historyColumns: ColumnDef<LabelPrintLog>[] = [
    {
      key: 'createdAt',
      header: 'Printed At',
      render: (row) => (
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {new Date(row.createdAt).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'entityType',
      header: 'Entity Type',
      render: (row) => (
        <StatusBadge tone={getEntityTone(row.entityType)}>
          {row.entityType.toUpperCase()}
        </StatusBadge>
      ),
    },
    {
      key: 'entityReference',
      header: 'Reference / Identifier',
      render: (row) => (
        <div>
          <strong style={{ fontFamily: 'monospace' }}>{row.entityReference}</strong>
          {row.isReprint && (
            <div style={{ marginTop: '0.25rem' }}>
              <StatusBadge tone="danger">{`REPRINT: ${row.reprintReason || 'Not stated'}`}</StatusBadge>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'formatSize',
      header: 'Format & Size',
      render: (row) => (
        <span style={{ fontSize: '0.8125rem' }}>
          <strong>{row.format.toUpperCase()}</strong> ({row.labelSize})
        </span>
      ),
    },
    {
      key: 'copies',
      header: 'Copies',
      render: (row) => row.copies,
    },
    {
      key: 'printedByName',
      header: 'Operator',
      render: (row) => (
        <span style={{ fontSize: '0.8125rem' }}>
          {row.printedByName || row.printedBy || 'System'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) =>
        canExecute ? (
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<RotateCcw size={14} />}
            onClick={() => handleOpenReprintDrawer(row)}
          >
            Reprint
          </Button>
        ) : null,
    },
  ];

  const templateColumns: ColumnDef<LabelTemplate>[] = [
    {
      key: 'code',
      header: 'Template Code',
      render: (row) => (
        <div>
          <strong style={{ fontFamily: 'monospace' }}>{row.code}</strong>
          {row.isDefault && (
            <span style={{ marginLeft: '0.5rem' }}>
              <StatusBadge tone="info">DEFAULT</StatusBadge>
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Template Name',
      render: (row) => row.name,
    },
    {
      key: 'entityType',
      header: 'Entity',
      render: (row) => (
        <StatusBadge tone={getEntityTone(row.entityType)}>
          {row.entityType.toUpperCase()}
        </StatusBadge>
      ),
    },
    {
      key: 'sizeFormat',
      header: 'Size & Format',
      render: (row) => `${row.labelSize} • ${row.format.toUpperCase()}`,
    },
    {
      key: 'scope',
      header: 'Scope',
      render: (row) => (
        <span style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
          {row.warehouseId ? 'Warehouse Specific' : 'System Global Default'}
        </span>
      ),
    },
    {
      key: 'version',
      header: 'Ver.',
      render: (row) => `v${row.version}`,
    },
  ];

  return (
    <AppShell
      title="Labels & Printing Management"
      subtitle="Industrial barcode, QR-code, and ZPL II label generation, print previews, template management, and audit reprinting."
      workspaceContext="Inbound & Inventory"
      breadcrumbs={[{ label: 'Labels & Printing' }]}
      headerActions={
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <WarehouseLookup
            value={warehouseId}
            onChange={(val) => {
              if (val) setWarehouseId(val);
            }}
          />
          <Button
            variant="secondary"
            leftIcon={<RefreshCw size={16} />}
            onClick={() => {
              loadWorkspaceData();
              if (activeTab === 'history') loadHistoryData(historyPagination.page);
            }}
          >
            Refresh
          </Button>
          {canManage && (
            <Button
              variant="primary"
              leftIcon={<Plus size={16} />}
              onClick={() => setIsAddTemplateDrawerOpen(true)}
            >
              Add Template
            </Button>
          )}
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', paddingBottom: '3rem' }}>
        {error && (
          <Alert tone="danger" title="System Error">
            {error}
          </Alert>
        )}

        {/* 1. Summary KPI Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '1rem',
          }}
        >
          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                    Total Printed
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                    {summary?.totalPrinted ?? 0}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(59, 130, 246, 0.1)',
                    color: 'var(--color-primary-600)',
                  }}
                >
                  <Printer size={22} />
                </div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                    Location Labels
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                    {summary?.locationLabels ?? 0}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(99, 102, 241, 0.1)',
                    color: '#6366f1',
                  }}
                >
                  <Layers size={22} />
                </div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                    Product SKU Labels
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                    {summary?.productLabels ?? 0}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(16, 185, 129, 0.1)',
                    color: '#10b981',
                  }}
                >
                  <Barcode size={22} />
                </div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                    Package Labels
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                    {summary?.packageLabels ?? 0}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(245, 158, 11, 0.1)',
                    color: '#f59e0b',
                  }}
                >
                  <Boxes size={22} />
                </div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                    Equipment Tags
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                    {summary?.equipmentTags ?? 0}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(139, 92, 246, 0.1)',
                    color: '#8b5cf6',
                  }}
                >
                  <Wrench size={22} />
                </div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardBody>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div>
                  <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                    Reprints Logged
                  </div>
                  <div style={{ fontSize: '1.75rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                    {summary?.reprintCount ?? 0}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.5rem',
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    color: '#ef4444',
                  }}
                >
                  <RotateCcw size={22} />
                </div>
              </div>
            </CardBody>
          </Card>
        </div>

        {/* 2. Workspace Tabs */}
        <Card>
          <CardBody>
            <Tabs
              activeId={activeTab}
              onChange={(tabId) => setActiveTab(tabId as 'generator' | 'history' | 'templates')}
              items={[
                { id: 'generator', label: 'Label Generator & Preview' },
                { id: 'history', label: `Print & Reprint History (${summary?.totalPrinted ?? 0})` },
                { id: 'templates', label: `Templates (${templates.length})` },
              ]}
            />
          </CardBody>
        </Card>

        {/* Tab 1: Generator & Preview */}
        {activeTab === 'generator' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 420px) 1fr', gap: '1.5rem' }}>
            {/* Generator Form */}
            <Card>
              <CardBody>
                <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.125rem', fontWeight: 600 }}>
                  Generate Label
                </h3>
                <form
                  onSubmit={handlePreviewLabel}
                  style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
                >
                  <FormField id="gen-entity-type" label="Target Entity Type" required>
                    <Select
                      id="gen-entity-type"
                      value={genEntityType}
                      onChange={(e) => {
                        setGenEntityType(e.target.value as LabelEntityType);
                        setGeneratedLabel(null);
                      }}
                      options={ENTITY_TYPE_OPTIONS}
                    />
                  </FormField>

                  <FormField
                    id="gen-entity-id"
                    label={
                      genEntityType === 'location'
                        ? 'Location'
                        : genEntityType === 'product'
                        ? 'Product / SKU'
                        : genEntityType === 'package'
                        ? 'Package / LPN / Tracking #'
                        : genEntityType === 'equipment'
                        ? 'Asset Tag'
                        : 'Gate Pass Number'
                    }
                    helperText="Select or enter the item to generate its barcode and label preview."
                    required
                  >
                    {genEntityType === 'location' && warehouseId ? (
                      <LocationLookup
                        id="gen-entity-id"
                        warehouseId={warehouseId}
                        value={genEntityId}
                        onChange={setGenEntityId}
                        emptyOptionLabel="Select location..."
                      />
                    ) : genEntityType === 'product' ? (
                      <ProductLookup
                        id="gen-entity-id"
                        value={genEntityId}
                        onChange={setGenEntityId}
                        emptyOptionLabel="Select product..."
                      />
                    ) : (
                      <Input
                        id="gen-entity-id"
                        placeholder={
                          genEntityType === 'location'
                            ? 'e.g. A01-01-01'
                            : genEntityType === 'package'
                            ? 'e.g. PKG-20261130-01'
                            : genEntityType === 'equipment'
                            ? 'e.g. FL-001'
                            : 'e.g. GP-2026-0001'
                        }
                        value={genEntityId}
                        onChange={(e) => setGenEntityId(e.target.value)}
                      />
                    )}
                  </FormField>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                    <FormField id="gen-label-size" label="Physical Size">
                      <Select
                        id="gen-label-size"
                        value={genLabelSize}
                        onChange={(e) => setGenLabelSize(e.target.value as LabelSize)}
                        options={LABEL_SIZE_OPTIONS}
                      />
                    </FormField>

                    <FormField id="gen-format" label="Output Format">
                      <Select
                        id="gen-format"
                        value={genFormat}
                        onChange={(e) => setGenFormat(e.target.value as LabelFormat)}
                        options={LABEL_FORMAT_OPTIONS}
                      />
                    </FormField>
                  </div>

                  <FormField id="gen-copies" label="Copies (1-99)">
                    <Input
                      id="gen-copies"
                      type="number"
                      min={1}
                      max={99}
                      value={genCopies}
                      onChange={(e) => setGenCopies(Number(e.target.value))}
                    />
                  </FormField>

                  <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                    <Button
                      type="submit"
                      variant="secondary"
                      style={{ flex: 1 }}
                      leftIcon={<Search size={16} />}
                      disabled={actionLoading}
                    >
                      {actionLoading ? 'Resolving...' : 'Preview Label'}
                    </Button>

                    {canExecute && (
                      <Button
                        type="button"
                        variant="primary"
                        style={{ flex: 1 }}
                        leftIcon={<Printer size={16} />}
                        onClick={handlePrintLabel}
                        disabled={actionLoading || !genEntityId.trim()}
                      >
                        Print Label
                      </Button>
                    )}
                  </div>
                </form>
              </CardBody>
            </Card>

            {/* Label Preview Card */}
            <Card>
              <CardBody>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: '1rem',
                  }}
                >
                  <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 600 }}>
                    Live Preview & Output
                  </h3>
                  {generatedLabel && (
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      {generatedLabel.zplPayload && (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            leftIcon={<Copy size={16} />}
                            onClick={() => copyToClipboard(generatedLabel.zplPayload!)}
                          >
                            Copy ZPL
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              const blob = new Blob([generatedLabel.zplPayload!], {
                                type: 'text/plain;charset=utf-8',
                              });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `${generatedLabel.entityReference || 'label'}.zpl`;
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                          >
                            Download ZPL
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {!generatedLabel ? (
                  <EmptyState
                    title="No Label Generated"
                    description="Select an entity type and enter an identifier on the left to render a live barcode and layout preview."
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                    {/* Visual Label Card representation */}
                    <div
                      style={{
                        border: '2px dashed var(--border-color)',
                        borderRadius: 'var(--radius-md)',
                        padding: '1.5rem',
                        backgroundColor: '#ffffff',
                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.05)',
                        color: '#000000',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          borderBottom: '2px solid #000000',
                          paddingBottom: '0.5rem',
                          marginBottom: '0.75rem',
                        }}
                      >
                        <div>
                          <div style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase' }}>
                            {generatedLabel.entityType.toUpperCase()} IDENTIFIER
                          </div>
                          <div style={{ fontSize: '1.25rem', fontWeight: 800 }}>
                            {generatedLabel.title}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <span style={{ fontSize: '0.75rem', border: '1px solid #000', padding: '2px 6px', fontWeight: 700 }}>
                            {generatedLabel.labelSize}
                          </span>
                          <div style={{ fontSize: '0.75rem', color: '#666', marginTop: '2px' }}>
                            {generatedLabel.format.toUpperCase()}
                          </div>
                        </div>
                      </div>

                      {generatedLabel.subtitle && (
                        <div style={{ fontSize: '0.875rem', marginBottom: '0.75rem', fontWeight: 500 }}>
                          {generatedLabel.subtitle}
                        </div>
                      )}

                      {/* Barcode & QR Display */}
                      <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', margin: '1rem 0' }}>
                        {generatedLabel.barcodeSvg && (
                          <div style={{ flex: 1, textAlign: 'center' }}>
                            <img
                              src={`data:image/svg+xml;utf8,${encodeURIComponent(generatedLabel.barcodeSvg)}`}
                              alt="Barcode"
                              style={{ maxWidth: '100%', height: 'auto', display: 'inline-block' }}
                            />
                          </div>
                        )}
                        {generatedLabel.qrSvg && (
                          <div
                            style={{
                              width: '80px',
                              height: '80px',
                              flexShrink: 0,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <img
                              src={`data:image/svg+xml;utf8,${encodeURIComponent(generatedLabel.qrSvg)}`}
                              alt="QR code"
                              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                            />
                          </div>
                        )}
                      </div>

                      {/* Metadata Badges */}
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: '0.5rem',
                          borderTop: '1px solid #ddd',
                          paddingTop: '0.75rem',
                          fontSize: '0.75rem',
                        }}
                      >
                        {Object.entries(generatedLabel.metadata || {}).map(([key, val]) => (
                          <span
                            key={key}
                            style={{
                              backgroundColor: '#f3f4f6',
                              padding: '2px 8px',
                              borderRadius: '4px',
                            }}
                          >
                            <strong>{key}:</strong> {String(val)}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Raw ZPL Payload Inspector */}
                    {generatedLabel.zplPayload && (
                      <div>
                        <div
                          style={{
                            fontSize: '0.8125rem',
                            fontWeight: 600,
                            color: 'var(--text-muted)',
                            marginBottom: '0.375rem',
                          }}
                        >
                          Raw ZPL II Text Stream:
                        </div>
                        <pre
                          style={{
                            backgroundColor: '#1e293b',
                            color: '#e2e8f0',
                            padding: '0.75rem',
                            borderRadius: 'var(--radius-sm)',
                            fontSize: '0.75rem',
                            overflowX: 'auto',
                            maxHeight: '160px',
                          }}
                        >
                          {generatedLabel.zplPayload}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </CardBody>
            </Card>
          </div>
        )}

        {/* Tab 2: History & Reprints */}
        {activeTab === 'history' && (
          <Card>
            <CardBody>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '1rem',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <Select
                    id="history-filter-type"
                    value={historyFilterType}
                    onChange={(e) => setHistoryFilterType(e.target.value)}
                    options={[
                      { value: '', label: 'All Entity Types' },
                      ...ENTITY_TYPE_OPTIONS,
                    ]}
                  />
                  <Button
                    size="sm"
                    variant={historyFilterReprint ? 'primary' : 'secondary'}
                    onClick={() =>
                      setHistoryFilterReprint((prev) => (prev === true ? undefined : true))
                    }
                  >
                    {historyFilterReprint ? 'Showing Reprints Only' : 'Filter: Reprints Only'}
                  </Button>
                </div>
              </div>

              {historyItems.length === 0 ? (
                <EmptyState
                  title="No Print History"
                  description="No label print jobs have been logged for this warehouse yet."
                />
              ) : (
                <>
                  <DataTable
                    columns={historyColumns}
                    rows={historyItems}
                    getRowKey={(row) => row.id}
                  />
                  <div style={{ marginTop: '1rem' }}>
                    <Pagination
                      page={historyPagination.page}
                      totalPages={historyPagination.totalPages}
                      totalItems={historyPagination.totalItems}
                      onPageChange={(page) => loadHistoryData(page)}
                    />
                  </div>
                </>
              )}
            </CardBody>
          </Card>
        )}

        {/* Tab 3: Templates */}
        {activeTab === 'templates' && (
          <Card>
            <CardBody>
              <DataTable
                columns={templateColumns}
                rows={templates}
                getRowKey={(row) => row.id}
              />
            </CardBody>
          </Card>
        )}
      </div>

      {/* Reprint Drawer */}
      <Drawer
        open={isReprintDrawerOpen}
        onClose={() => setIsReprintDrawerOpen(false)}
        title="Execute Label Reprint"
      >
        <form onSubmit={handleExecuteReprint} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {reprintTarget && (
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
              Original: {reprintTarget.entityReference} ({reprintTarget.entityType.toUpperCase()})
            </div>
          )}
          <Alert tone="warning" title="Audit Controlled Action">
            All reprints are permanently logged with operator identification and a mandatory reprint reason for inventory integrity and traceability.
          </Alert>

          <FormField id="reprint-reason" label="Reprint Reason" required helperText="Select the operational reason for re-issuing this label">
            <Select
              id="reprint-reason"
              value={reprintReason}
              onChange={(e) => setReprintReason(e.target.value as ReprintReason)}
              options={REPRINT_REASON_OPTIONS}
            />
          </FormField>

          <FormField id="reprint-copies" label="Copies">
            <Input
              id="reprint-copies"
              type="number"
              min={1}
              max={50}
              value={reprintCopies}
              onChange={(e) => setReprintCopies(Number(e.target.value))}
            />
          </FormField>

          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
            <Button
              type="button"
              variant="secondary"
              style={{ flex: 1 }}
              onClick={() => setIsReprintDrawerOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              style={{ flex: 1 }}
              disabled={actionLoading}
            >
              {actionLoading ? 'Recording...' : 'Confirm Reprint'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Add Template Drawer */}
      <Drawer
        open={isAddTemplateDrawerOpen}
        onClose={() => setIsAddTemplateDrawerOpen(false)}
        title="Create Label Template"
      >
        <form onSubmit={handleCreateTemplate} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-muted)' }}>
            Define a warehouse-specific barcode or ZPL layout template
          </div>
          <FormField id="tmpl-code" label="Template Code" required helperText="e.g. WH-CUSTOM-4X2">
            <Input
              id="tmpl-code"
              placeholder="CUSTOM-CODE"
              value={newTemplateCode}
              onChange={(e) => setNewTemplateCode(e.target.value)}
            />
          </FormField>

          <FormField id="tmpl-name" label="Template Name" required helperText="Descriptive label template name">
            <Input
              id="tmpl-name"
              placeholder="Custom Rack Bin Label"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
            />
          </FormField>

          <FormField id="tmpl-entity-type" label="Target Entity Type">
            <Select
              id="tmpl-entity-type"
              value={newTemplateEntityType}
              onChange={(e) => setNewTemplateEntityType(e.target.value as LabelEntityType)}
              options={ENTITY_TYPE_OPTIONS}
            />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <FormField id="tmpl-size" label="Physical Size">
              <Select
                id="tmpl-size"
                value={newTemplateSize}
                onChange={(e) => setNewTemplateSize(e.target.value as LabelSize)}
                options={LABEL_SIZE_OPTIONS}
              />
            </FormField>

            <FormField id="tmpl-format" label="Format">
              <Select
                id="tmpl-format"
                value={newTemplateFormat}
                onChange={(e) => setNewTemplateFormat(e.target.value as LabelFormat)}
                options={LABEL_FORMAT_OPTIONS}
              />
            </FormField>
          </div>

          <FormField id="tmpl-content" label="Content Template (ZPL / HTML / Text)" helperText="Use {{title}}, {{barcode}}, {{qr}} placeholders">
            <Textarea
              id="tmpl-content"
              rows={6}
              value={newTemplateContent}
              onChange={(e) => setNewTemplateContent(e.target.value)}
            />
          </FormField>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <input
              type="checkbox"
              id="tmpl-is-default"
              checked={newTemplateIsDefault}
              onChange={(e) => setNewTemplateIsDefault(e.target.checked)}
            />
            <label htmlFor="tmpl-is-default" style={{ fontSize: '0.875rem' }}>
              Set as default template for this entity type in warehouse
            </label>
          </div>

          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
            <Button
              type="button"
              variant="secondary"
              style={{ flex: 1 }}
              onClick={() => setIsAddTemplateDrawerOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              style={{ flex: 1 }}
              disabled={actionLoading}
            >
              {actionLoading ? 'Saving...' : 'Create Template'}
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
export default LabelsWorkspacePage;
