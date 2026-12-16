import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal, Plus, Upload } from 'lucide-react';
import {
  CreateProductSchema,
  WH03_IMPORT_ROLES,
  WH03_STATUS_ROLES,
  WH03_WRITE_ROLES,
  type BarcodeType,
  type Client,
  type EnvironmentType,
  type HazardClass,
  type PickingRule,
  type Product,
  type ProductBaseUom,
  type ProductStatus,
  type Warehouse,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Checkbox,
  DataTable,
  Drawer,
  DropdownMenu,
  FormField,
  Input,
  Pagination,
  Select,
  StatusBadge,
  TableToolbar,
  Textarea,
  IconButton,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { useSyncedClientFilter } from '../../app/ClientContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listWarehouses } from '../../services/wh01Client.js';
import { listClients } from '../../services/wh02Client.js';
import { changeProductStatus, createProduct, listProducts } from '../../services/wh03Client.js';
import { ProductImportDrawer } from './ProductImportDrawer.js';
import { PackagingTemplatesDrawer } from './PackagingTemplatesDrawer.js';
import { BulkBarcodeDrawer } from './BulkBarcodeDrawer.js';

const PRODUCT_STATUS_TONE: Record<ProductStatus, StatusTone> = {
  draft: 'neutral',
  active: 'success',
  discontinued: 'danger',
};

export function ProductsListPage() {
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canWrite = hasAnyRole(WH03_WRITE_ROLES);
  const canChangeStatus = hasAnyRole(WH03_STATUS_ROLES);
  const canImport = hasAnyRole(WH03_IMPORT_ROLES);

  const [items, setItems] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const { clientFilter, setClientFilter } = useSyncedClientFilter();
  const [statusFilter, setStatusFilter] = useState('');
  const [envFilter, setEnvFilter] = useState('');
  const [trackingFilter, setTrackingFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Import CSV Drawer
  const [importOpen, setImportOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [barcodeImportOpen, setBarcodeImportOpen] = useState(false);

  // Create Product Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [formClientId, setFormClientId] = useState('');
  const [skuCode, setSkuCode] = useState('');
  const [clientSku, setClientSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [baseUom, setBaseUom] = useState<ProductBaseUom>('unit');
  const [initialStatus, setInitialStatus] = useState<'draft' | 'active'>('draft');
  const [environmentType, setEnvironmentType] = useState<EnvironmentType>('ambient');
  const [hazardClass, setHazardClass] = useState<HazardClass>('non_hazardous');
  const [pickingRule, setPickingRule] = useState<PickingRule>('FIFO');
  const [trackBatch, setTrackBatch] = useState(false);
  const [trackSerial, setTrackSerial] = useState(false);
  const [trackExpiry, setTrackExpiry] = useState(false);
  const [shelfLifeDays, setShelfLifeDays] = useState('');
  const [minRemainingShelfLifeDays, setMinRemainingShelfLifeDays] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [lengthCm, setLengthCm] = useState('');
  const [widthCm, setWidthCm] = useState('');
  const [heightCm, setHeightCm] = useState('');
  const [primaryBarcodeValue, setPrimaryBarcodeValue] = useState('');
  const [primaryBarcodeType, setPrimaryBarcodeType] = useState<BarcodeType>('CODE128');
  const [autoGenerateBarcode, setAutoGenerateBarcode] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Status Transition Drawer
  const [statusTarget, setStatusTarget] = useState<{
    product: Product;
    nextStatus: ProductStatus;
  } | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  const loadWarehouses = useCallback(async () => {
    try {
      const res = await listWarehouses({ page: 1, pageSize: 100 });
      setWarehouses(res.items);
    } catch {
      // Warehouse filter remains optional if listWarehouses is unavailable
    }
  }, []);

  const loadClients = useCallback(async () => {
    try {
      const res = await listClients({
        page: 1,
        pageSize: 100,
        allocatedToMyWarehouses: true,
      });
      setClients(res.items);
    } catch {
      // Client filter remains optional if listClients is unavailable
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listProducts({
        page,
        pageSize: 25,
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(clientFilter ? { clientId: clientFilter } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter as ProductStatus } : {}),
        ...(envFilter ? { environmentType: envFilter as EnvironmentType } : {}),
        ...(trackingFilter === 'batch' ? { trackBatch: true } : {}),
        ...(trackingFilter === 'serial' ? { trackSerial: true } : {}),
        ...(trackingFilter === 'expiry' ? { trackExpiry: true } : {}),
      });
      setItems(res.items);
      setTotalPages(res.pagination.totalPages);
      setTotalItems(res.pagination.totalItems);
    } catch (err: unknown) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Failed to load products.',
      );
    } finally {
      setLoading(false);
    }
  }, [page, warehouseFilter, clientFilter, search, statusFilter, envFilter, trackingFilter]);

  useEffect(() => {
    void loadWarehouses();
    void loadClients();
  }, [loadWarehouses, loadClients]);

  useEffect(() => {
    void load();
  }, [load]);

  const resetCreateForm = () => {
    setFormClientId('');
    setSkuCode('');
    setClientSku('');
    setName('');
    setCategory('');
    setDescription('');
    setBaseUom('unit');
    setInitialStatus('draft');
    setEnvironmentType('ambient');
    setHazardClass('non_hazardous');
    setPickingRule('FIFO');
    setTrackBatch(false);
    setTrackSerial(false);
    setTrackExpiry(false);
    setShelfLifeDays('');
    setMinRemainingShelfLifeDays('');
    setWeightKg('');
    setLengthCm('');
    setWidthCm('');
    setHeightCm('');
    setPrimaryBarcodeValue('');
    setPrimaryBarcodeType('EAN13');
    setFormError(null);
    setFieldErrors({});
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const rawPayload = {
      clientId: formClientId,
      skuCode,
      clientSku: clientSku.trim() ? clientSku.trim() : null,
      name,
      description: description.trim() ? description.trim() : null,
      category: category.trim() ? category.trim() : null,
      baseUom,
      status: initialStatus,
      environmentType,
      hazardClass,
      pickingRule,
      trackBatch,
      trackSerial,
      trackExpiry,
      shelfLifeDays: shelfLifeDays.trim() ? Number(shelfLifeDays) : null,
      minRemainingShelfLifeDays: minRemainingShelfLifeDays.trim()
        ? Number(minRemainingShelfLifeDays)
        : null,
      weightKg: weightKg.trim() ? Number(weightKg) : null,
      lengthCm: lengthCm.trim() ? Number(lengthCm) : null,
      widthCm: widthCm.trim() ? Number(widthCm) : null,
      heightCm: heightCm.trim() ? Number(heightCm) : null,
      ...(primaryBarcodeValue.trim()
        ? {
          primaryBarcode: {
            barcodeValue: primaryBarcodeValue.trim(),
            barcodeType: primaryBarcodeType,
          },
        }
        : autoGenerateBarcode && skuCode.trim()
          ? {
            primaryBarcode: {
              barcodeValue: `WK-${skuCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '')}`,
              barcodeType: primaryBarcodeType === 'EAN13' ? 'CODE128' : primaryBarcodeType,
            },
          }
          : {}),
    };

    const parsed = CreateProductSchema.safeParse(rawPayload);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || '_form';
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      setFormError(parsed.error.issues[0]?.message ?? 'Please correct the highlighted fields.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createProduct(parsed.data);
      pushToast({
        tone: 'success',
        title: 'Product created',
        description: `${created.skuCode} (${created.name}) saved as ${created.status}.`,
      });
      setCreateOpen(false);
      resetCreateForm();
      await load();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to create product.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!statusTarget) return;
    if (statusReason.trim().length < 5) {
      setStatusError('Reason must be at least 5 characters.');
      return;
    }
    setStatusSubmitting(true);
    setStatusError(null);
    try {
      await changeProductStatus(statusTarget.product.id, {
        status: statusTarget.nextStatus,
        reason: statusReason.trim(),
      });
      pushToast({
        tone: 'success',
        title: 'Product status updated',
        description: `${statusTarget.product.skuCode} is now ${statusTarget.nextStatus}.`,
      });
      setStatusTarget(null);
      setStatusReason('');
      await load();
    } catch (err: unknown) {
      setStatusError(err instanceof Error ? err.message : 'Unable to update product status.');
    } finally {
      setStatusSubmitting(false);
    }
  };

  const columns: ColumnDef<Product>[] = [
    {
      key: 'image',
      header: 'Visual',
      render: (r) =>
        r.primaryImageUrl ? (
          <img
            src={r.primaryImageUrl}
            alt={r.name}
            style={{
              width: 36,
              height: 36,
              objectFit: 'cover',
              borderRadius: 4,
              border: '1px solid var(--color-border)',
              display: 'block',
            }}
          />
        ) : (
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 4,
              backgroundColor: 'var(--color-surface-muted)',
              border: '1px dashed var(--color-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '10px',
              color: 'var(--color-text-muted)',
            }}
          >
            —
          </div>
        ),
    },
    {
      key: 'skuCode',
      header: 'SKU Code',
      render: (r) => (
        <Link
          to={`/products/${r.id}`}
          style={{
            fontWeight: 600,
            fontFamily: 'var(--font-mono)',
            color: 'var(--color-primary)',
            textDecoration: 'none',
          }}
        >
          {r.skuCode}
        </Link>
      ),
    },
    { key: 'name', header: 'Product Name', render: (r) => r.name },
    {
      key: 'client',
      header: 'Client',
      render: (r) => (r.clientCode ? <code>{r.clientCode}</code> : '—'),
    },
    {
      key: 'barcode',
      header: 'Primary Barcode',
      render: (r) => <code>{r.primaryBarcode ?? '—'}</code>,
    },
    { key: 'uom', header: 'Base UOM', render: (r) => r.baseUom },
    {
      key: 'tracking',
      header: 'Tracking',
      render: (r) => {
        const flags: string[] = [];
        if (r.trackBatch) flags.push('Batch');
        if (r.trackSerial) flags.push('Serial');
        if (r.trackExpiry) flags.push('Expiry');
        return flags.length > 0 ? flags.join(', ') : 'None';
      },
    },
    {
      key: 'storage',
      header: 'Storage / Handling',
      render: (r) => `${r.environmentType} · ${r.hazardClass}`,
    },
    { key: 'picking', header: 'Picking', render: (r) => r.pickingRule },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={PRODUCT_STATUS_TONE[r.status]}>{r.status}</StatusBadge>,
    },
    ...(canChangeStatus
      ? [
        {
          key: 'actions',
          header: '',
          render: (r: Product) => (
            <DropdownMenu
              trigger={
                <IconButton label={`Actions for ${r.skuCode}`} size="sm">
                  <MoreHorizontal size={16} />
                </IconButton>
              }
              items={[
                {
                  id: 'activate',
                  label: r.status === 'discontinued' ? 'Reactivate' : 'Activate',
                  disabled: r.status === 'active',
                  onSelect: () => {
                    setStatusReason('');
                    setStatusError(null);
                    setStatusTarget({ product: r, nextStatus: 'active' });
                  },
                },
                {
                  id: 'discontinue',
                  label: 'Discontinue',
                  destructive: true,
                  disabled: r.status === 'discontinued',
                  onSelect: () => {
                    setStatusReason('');
                    setStatusError(null);
                    setStatusTarget({ product: r, nextStatus: 'discontinued' });
                  },
                },
              ]}
            />
          ),
        },
      ]
      : []),
  ];

  return (
    <AppShell
      title="Products & SKUs"
      subtitle="Manage client-owned SKU master data, packaging UOMs, barcodes, and storage compatibility."
      breadcrumbs={[{ label: 'Operations' }, { label: 'Product & Master Data' }]}
      workspaceContext="Product & Master Data"
      {...(canWrite || canImport
        ? {
          headerActions: (
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              {canWrite ? (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setTemplatesOpen(true)}
                >
                  Packaging Templates
                </Button>
              ) : null}
              {canImport ? (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => setBarcodeImportOpen(true)}
                >
                  Import Barcodes
                </Button>
              ) : null}
              {canImport ? (
                <Button
                  variant="secondary"
                  size="md"
                  leftIcon={<Upload size={16} />}
                  onClick={() => setImportOpen(true)}
                >
                  Import Products
                </Button>
              ) : null}
              {canWrite ? (
                <Button
                  variant="primary"
                  size="md"
                  leftIcon={<Plus size={16} />}
                  onClick={() => setCreateOpen(true)}
                >
                  Create Product
                </Button>
              ) : null}
            </div>
          ),
        }
        : {})}
    >
      <TableToolbar
        searchValue={search}
        onSearchChange={(val) => {
          setSearch(val);
          setPage(1);
        }}
        searchPlaceholder="Search SKU, name, or barcode..."
        filters={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <Select
              aria-label="Filter by warehouse"
              value={warehouseFilter}
              onChange={(e) => {
                setWarehouseFilter(e.target.value);
                setPage(1);
              }}
              options={[
                ...(user?.hasGlobalWarehouseAccess || warehouses.length > 1
                  ? [{ value: '', label: 'All Warehouses' }]
                  : []),
                ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
              ]}
            />
            <Select
              aria-label="Filter by client"
              value={clientFilter}
              onChange={(e) => {
                setClientFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Clients' },
                ...clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
              ]}
            />
            <Select
              aria-label="Filter by product status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Statuses' },
                { value: 'draft', label: 'Draft' },
                { value: 'active', label: 'Active' },
                { value: 'discontinued', label: 'Discontinued' },
              ]}
            />
            <Select
              aria-label="Filter by storage environment"
              value={envFilter}
              onChange={(e) => {
                setEnvFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Environments' },
                { value: 'ambient', label: 'Ambient' },
                { value: 'chilled', label: 'Chilled' },
                { value: 'frozen', label: 'Frozen' },
                { value: 'climate_controlled', label: 'Climate Controlled' },
              ]}
            />
            <Select
              aria-label="Filter by tracking"
              value={trackingFilter}
              onChange={(e) => {
                setTrackingFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Tracking' },
                { value: 'batch', label: 'Batch Tracked' },
                { value: 'serial', label: 'Serial Tracked' },
                { value: 'expiry', label: 'Expiry Tracked' },
              ]}
            />
          </div>
        }
      />

      <DataTable
        columns={columns}
        rows={items}
        getRowKey={(r) => r.id}
        loading={loading}
        {...(error ? { error } : {})}
        onRetry={() => void load()}
        emptyTitle="No products found"
        emptyDescription="Create a product or import a client CSV catalog to get started."
      />

      <Pagination page={page} totalPages={totalPages} totalItems={totalItems} onPageChange={setPage} />

      <Drawer open={createOpen} title="Create Product" onClose={() => setCreateOpen(false)}>
        <form
          onSubmit={(e) => void handleCreate(e)}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}
        >
          {formError ? (
            <Alert tone="danger" title="Validation error">
              {formError}
            </Alert>
          ) : null}

          {clients.filter((c) => c.status !== 'offboarded').length === 0 ? (
            <Alert tone="warning" title="No clients available in your warehouse scope">
              No active or onboarding clients are allocated to your assigned warehouse(s). Ask a
              Warehouse Admin to allocate a client to your warehouse or assign your account to the
              client&apos;s warehouse under Employees.
            </Alert>
          ) : null}

          <FormField
            id="p-client"
            label="Client"
            required
            {...(fieldErrors.clientId ? { error: fieldErrors.clientId } : {})}
          >
            <Select
              id="p-client"
              required
              value={formClientId}
              onChange={(e) => setFormClientId(e.target.value)}
              options={[
                { value: '', label: 'Select client...' },
                ...clients
                  .filter((c) => c.status !== 'offboarded')
                  .map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
              ]}
            />
          </FormField>

          <div className="grid-2">
            <FormField
              id="p-sku"
              label="SKU Code"
              required
              {...(fieldErrors.skuCode ? { error: fieldErrors.skuCode } : {})}
            >
              <Input
                id="p-sku"
                required
                value={skuCode}
                onChange={(e) => setSkuCode(e.target.value.toUpperCase())}
                placeholder="SKU-001"
              />
            </FormField>
            <FormField id="p-client-sku" label="Client ERP SKU">
              <Input
                id="p-client-sku"
                value={clientSku}
                onChange={(e) => setClientSku(e.target.value)}
                placeholder="Optional"
              />
            </FormField>
          </div>

          <FormField
            id="p-name"
            label="Product Name"
            required
            {...(fieldErrors.name ? { error: fieldErrors.name } : {})}
          >
            <Input
              id="p-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Organic Green Tea 100g"
            />
          </FormField>

          <div className="grid-2">
            <FormField id="p-category" label="Category">
              <Input
                id="p-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Beverages"
              />
            </FormField>
            <FormField id="p-status" label="Initial Status" required>
              <Select
                id="p-status"
                value={initialStatus}
                onChange={(e) => setInitialStatus(e.target.value as 'draft' | 'active')}
                options={[
                  { value: 'draft', label: 'Draft' },
                  { value: 'active', label: 'Active' },
                ]}
              />
            </FormField>
          </div>

          <FormField id="p-desc" label="Description">
            <Textarea
              id="p-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional handling or catalog notes"
            />
          </FormField>

          <div className="grid-2">
            <FormField id="p-uom" label="Base UOM" required>
              <Select
                id="p-uom"
                value={baseUom}
                onChange={(e) => {
                  const next = e.target.value as ProductBaseUom;
                  setBaseUom(next);
                  if (next !== 'unit') setTrackSerial(false);
                }}
                options={[
                  { value: 'unit', label: 'Unit' },
                  { value: 'kg', label: 'Kilogram (kg)' },
                  { value: 'litre', label: 'Litre' },
                ]}
              />
            </FormField>
            <FormField
              id="p-picking"
              label="Picking Rule"
              required
              {...(fieldErrors.pickingRule ? { error: fieldErrors.pickingRule } : {})}
            >
              <Select
                id="p-picking"
                value={pickingRule}
                onChange={(e) => {
                  const next = e.target.value as PickingRule;
                  setPickingRule(next);
                  if (next === 'FEFO') setTrackExpiry(true);
                }}
                options={[
                  { value: 'FIFO', label: 'FIFO' },
                  { value: 'FEFO', label: 'FEFO (Requires Expiry)' },
                  { value: 'LIFO', label: 'LIFO' },
                ]}
              />
            </FormField>
          </div>

          <div className="grid-2">
            <FormField id="p-env" label="Environment Type" required>
              <Select
                id="p-env"
                value={environmentType}
                onChange={(e) => setEnvironmentType(e.target.value as EnvironmentType)}
                options={[
                  { value: 'ambient', label: 'Ambient' },
                  { value: 'chilled', label: 'Chilled' },
                  { value: 'frozen', label: 'Frozen' },
                  { value: 'climate_controlled', label: 'Climate Controlled' },
                ]}
              />
            </FormField>
            <FormField id="p-hazard" label="Hazard / Handling Class" required>
              <Select
                id="p-hazard"
                value={hazardClass}
                onChange={(e) => setHazardClass(e.target.value as HazardClass)}
                options={[
                  { value: 'non_hazardous', label: 'Non-Hazardous' },
                  { value: 'fragile', label: 'Fragile' },
                  { value: 'flammable', label: 'Flammable' },
                  { value: 'corrosive', label: 'Corrosive' },
                  { value: 'high_value', label: 'High Value' },
                ]}
              />
            </FormField>
          </div>

          <div className="ops-field">
            <span className="ops-label">Tracking Requirements</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
              <Checkbox
                label="Track Batch"
                checked={trackBatch}
                onChange={(e) => setTrackBatch(e.target.checked)}
              />
              <Checkbox
                label="Track Serial (Unit only)"
                checked={trackSerial}
                disabled={baseUom !== 'unit'}
                onChange={(e) => setTrackSerial(e.target.checked)}
              />
              <Checkbox
                label="Track Expiry"
                checked={trackExpiry}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setTrackExpiry(checked);
                  if (!checked && pickingRule === 'FEFO') setPickingRule('FIFO');
                }}
              />
            </div>
          </div>

          {trackExpiry ? (
            <div className="grid-2">
              <FormField
                id="p-shelf"
                label="Shelf Life (Days)"
                {...(fieldErrors.shelfLifeDays ? { error: fieldErrors.shelfLifeDays } : {})}
              >
                <Input
                  id="p-shelf"
                  type="number"
                  min={1}
                  value={shelfLifeDays}
                  onChange={(e) => setShelfLifeDays(e.target.value)}
                />
              </FormField>
              <FormField
                id="p-min-shelf"
                label="Min Remaining Shelf Life (Days)"
                {...(fieldErrors.minRemainingShelfLifeDays
                  ? { error: fieldErrors.minRemainingShelfLifeDays }
                  : {})}
              >
                <Input
                  id="p-min-shelf"
                  type="number"
                  min={0}
                  value={minRemainingShelfLifeDays}
                  onChange={(e) => setMinRemainingShelfLifeDays(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}

          <div className="grid-2">
            <FormField id="p-weight" label="Weight (kg)">
              <Input
                id="p-weight"
                type="number"
                step="0.0001"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
              />
            </FormField>
            <FormField
              id="p-len"
              label="Length (cm)"
              {...(fieldErrors.lengthCm ? { error: fieldErrors.lengthCm } : {})}
            >
              <Input
                id="p-len"
                type="number"
                step="0.01"
                value={lengthCm}
                onChange={(e) => setLengthCm(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid-2">
            <FormField id="p-wid" label="Width (cm)">
              <Input
                id="p-wid"
                type="number"
                step="0.01"
                value={widthCm}
                onChange={(e) => setWidthCm(e.target.value)}
              />
            </FormField>
            <FormField id="p-hei" label="Height (cm)">
              <Input
                id="p-hei"
                type="number"
                step="0.01"
                value={heightCm}
                onChange={(e) => setHeightCm(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid-2">
            <FormField
              id="p-bc-val"
              label="Primary Barcode"
              {...(autoGenerateBarcode && !primaryBarcodeValue.trim()
                ? { helperText: 'Auto-generates WK-<SKU> if left blank' }
                : {})}
            >
              <Input
                id="p-bc-val"
                value={primaryBarcodeValue}
                onChange={(e) => setPrimaryBarcodeValue(e.target.value)}
                placeholder={autoGenerateBarcode ? 'Auto-generated from SKU' : '8901234567890'}
              />
            </FormField>
            <FormField id="p-bc-type" label="Barcode Type">
              <Select
                id="p-bc-type"
                value={primaryBarcodeType}
                onChange={(e) => setPrimaryBarcodeType(e.target.value as BarcodeType)}
                options={[
                  { value: 'EAN13', label: 'EAN13' },
                  { value: 'UPC', label: 'UPC' },
                  { value: 'GTIN14', label: 'GTIN14' },
                  { value: 'CODE128', label: 'CODE128' },
                  { value: 'INTERNAL', label: 'INTERNAL' },
                ]}
              />
            </FormField>
          </div>
          <Checkbox
            label="Auto-generate scannable barcode if Primary Barcode is blank"
            checked={autoGenerateBarcode}
            onChange={(e) => setAutoGenerateBarcode(e.target.checked)}
          />

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={submitting}>
              Create Product
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(statusTarget)}
        title={
          statusTarget
            ? `${statusTarget.nextStatus === 'discontinued' ? 'Discontinue' : 'Activate'} ${statusTarget.product.skuCode}`
            : 'Change Product Status'
        }
        onClose={() => setStatusTarget(null)}
      >
        <form
          onSubmit={(e) => void handleStatusSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}
        >
          {statusError ? (
            <Alert tone="danger" title="Status update failed">
              {statusError}
            </Alert>
          ) : null}
          <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
            Transitioning <strong>{statusTarget?.product.skuCode}</strong> from{' '}
            <strong>{statusTarget?.product.status}</strong> to{' '}
            <strong>{statusTarget?.nextStatus}</strong>.
          </p>
          <FormField
            id="p-status-reason"
            label="Reason"
            required
            helperText="Minimum 5 characters (recorded in immutable audit log)."
          >
            <Textarea
              id="p-status-reason"
              required
              value={statusReason}
              onChange={(e) => setStatusReason(e.target.value)}
              placeholder="Reason for lifecycle change"
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setStatusTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={statusTarget?.nextStatus === 'discontinued' ? 'danger' : 'primary'}
              loading={statusSubmitting}
            >
              Confirm Transition
            </Button>
          </div>
        </form>
      </Drawer>

      <ProductImportDrawer
        open={importOpen}
        clients={clients}
        onClose={() => setImportOpen(false)}
        onImported={() => void load()}
      />

      <PackagingTemplatesDrawer
        open={templatesOpen}
        clients={clients}
        products={items}
        onClose={() => setTemplatesOpen(false)}
        onApplied={() => void load()}
      />

      <BulkBarcodeDrawer
        open={barcodeImportOpen}
        clients={clients}
        onClose={() => setBarcodeImportOpen(false)}
        onImported={() => void load()}
      />
    </AppShell>
  );
}
