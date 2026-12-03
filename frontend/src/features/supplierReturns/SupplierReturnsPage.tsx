import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  WH12_EXECUTE_ROLES,
  WH12_MANAGE_ROLES,
  type Client,
  type Location,
  type Product,
  type SupplierReturnOrder,
  type Warehouse,
} from '@ops/contracts';
import {
  Button,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listLocations, listWarehouses } from '../../services/wh01Client.js';
import { listClients } from '../../services/wh02Client.js';
import { listProducts } from '../../services/wh03Client.js';
import {
  approveSupplierReturn,
  createSupplierReturn,
  issueSupplierDebitNote,
  listSupplierReturns,
  settleSupplierReturn,
  shipSupplierReturn,
} from '../../services/supplierReturnsClient.js';

export function SupplierReturnsPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [returns, setReturns] = useState<SupplierReturnOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create Supplier Return Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [clients, setClients] = useState<Client[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [clientId, setClientId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [reasonCode, setReasonCode] = useState('defective_inbound');
  const [notes, setNotes] = useState('');
  const [productId, setProductId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [stockState, setStockState] = useState<'available' | 'quarantined' | 'blocked' | 'damaged'>('quarantined');
  const [qtyBase, setQtyBase] = useState('1');
  const [unitCost, setUnitCost] = useState('0');

  const canManage = user ? user.roles.some((r) => WH12_MANAGE_ROLES.includes(r)) : false;
  const canExecute = user ? user.roles.some((r) => WH12_EXECUTE_ROLES.includes(r)) : false;

  const loadData = useCallback(async () => {
    if (!selectedWarehouseId) return;
    setLoading(true);
    setError(null);
    try {
      const items = await listSupplierReturns(selectedWarehouseId);
      setReturns(items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load supplier returns.');
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId]);

  useEffect(() => {
    void (async () => {
      try {
        const whPage = await listWarehouses({ page: 1, pageSize: 100 });
        setWarehouses(whPage.items);
        if (whPage.items[0]) {
          setSelectedWarehouseId(whPage.items[0].id);
        } else {
          setLoading(false);
        }
      } catch {
        setError('Failed to load warehouses.');
        setLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (selectedWarehouseId) void loadData();
  }, [selectedWarehouseId, loadData]);

  const openCreateDrawer = async () => {
    setCreateOpen(true);
    try {
      const [clRes, prRes, locRes] = await Promise.all([
        listClients({ page: 1, pageSize: 100 }),
        listProducts({ page: 1, pageSize: 100 }),
        selectedWarehouseId ? listLocations(selectedWarehouseId, { page: 1, pageSize: 100 }) : Promise.resolve({ items: [] as Location[] }),
      ]);
      setClients(clRes.items);
      setProducts(prRes.items);
      setLocations(locRes.items);
      if (clRes.items[0] && !clientId) setClientId(clRes.items[0].id);
      if (prRes.items[0] && !productId) setProductId(prRes.items[0].id);
      if (locRes.items[0] && !locationId) setLocationId(locRes.items[0].id);
    } catch {
      pushToast({ title: 'Failed to load lookup data', tone: 'danger' });
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWarehouseId || !clientId || !productId || !locationId) {
      pushToast({ title: 'Missing required fields', tone: 'warning' });
      return;
    }
    setSubmitting(true);
    try {
      await createSupplierReturn({
        warehouseId: selectedWarehouseId,
        clientId,
        supplierName: supplierName.trim(),
        reasonCode,
        currency: 'INR',
        notes: notes.trim() || undefined,
        lines: [
          {
            productId,
            locationId,
            stockState,
            qtyBase: Number(qtyBase),
            unitCost: Number(unitCost),
          },
        ],
      });
      pushToast({ title: 'Supplier return created', tone: 'success' });
      setCreateOpen(false);
      setSupplierName('');
      setNotes('');
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Create failed',
        description: err instanceof ApiClientError ? err.message : 'Unable to create supplier return.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = async (label: string, fn: () => Promise<SupplierReturnOrder>) => {
    setSubmitting(true);
    try {
      await fn();
      pushToast({ title: `${label} succeeded`, tone: 'success' });
      await loadData();
    } catch (err) {
      pushToast({
        title: `${label} failed`,
        description: err instanceof ApiClientError ? err.message : 'Operation failed.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnDef<SupplierReturnOrder>[] = [
    { key: 'returnNumber', header: 'Return #', render: (r) => <span className="font-mono">{r.returnNumber}</span> },
    { key: 'supplierName', header: 'Supplier', render: (r) => r.supplierName },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge>{r.status}</StatusBadge> },
    { key: 'qty', header: 'Total Qty', render: (r) => r.totalQtyBase },
    { key: 'debit', header: 'Debit Amount', render: (r) => `${r.currency} ${r.totalDebitAmount}` },
    { key: 'debitNote', header: 'Debit Note #', render: (r) => r.debitNoteNumber ?? '-' },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-2">
          {r.status === 'draft' && canManage && (
            <Button size="sm" disabled={submitting} onClick={() => void runAction('Approve', () => approveSupplierReturn(r.id, r.version))}>
              Approve
            </Button>
          )}
          {r.status === 'approved' && canExecute && (
            <Button size="sm" disabled={submitting} onClick={() => void runAction('Ship', () => shipSupplierReturn(r.id, r.version))}>
              Ship & Post Ledger
            </Button>
          )}
          {r.status === 'shipped' && canManage && (
            <Button size="sm" disabled={submitting} onClick={() => void runAction('Issue Debit', () => issueSupplierDebitNote(r.id, r.version))}>
              Issue Debit Note
            </Button>
          )}
          {r.status === 'debit_issued' && canManage && (
            <Button size="sm" disabled={submitting} onClick={() => void runAction('Settle', () => settleSupplierReturn(r.id, r.version))}>
              Settle
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <AppShell
      title="Supplier Returns & Financial Debit"
      subtitle="Manage vendor return authorizations, WH-06 ledger write-offs, and supplier debit notes."
      breadcrumbs={[{ label: 'Returns' }, { label: 'Supplier Returns' }]}
      headerActions={
        canManage ? (
          <Button variant="primary" onClick={() => void openCreateDrawer()}>
            Create Supplier Return
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="w-72">
          <FormField id="sr-wh" label="Warehouse">
            <Select
              id="sr-wh"
              value={selectedWarehouseId}
              onChange={(e) => setSelectedWarehouseId(e.target.value)}
              options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
            />
          </FormField>
        </div>

        {loading && <LoadingState message="Loading supplier returns..." />}
        {!loading && error && <ErrorState title="Unable to load" description={error} onAction={() => void loadData()} />}
        {!loading && !error && (
          returns.length === 0 ? (
            <EmptyState title="No supplier returns" description="No supplier return orders recorded for this warehouse." />
          ) : (
            <DataTable columns={columns} rows={returns} getRowKey={(r) => r.id} />
          )
        )}
      </div>

      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="Create Supplier Return Order">
        <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-3">
          <FormField id="sr-create-client" label="Client" required>
            <Select
              id="sr-create-client"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              options={clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` }))}
            />
          </FormField>
          <FormField id="sr-create-supplier" label="Supplier Name" required>
            <Input
              id="sr-create-supplier"
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder="e.g. Ceramic Makers India"
              required
            />
          </FormField>
          <FormField id="sr-create-reason" label="Reason Code" required>
            <Select
              id="sr-create-reason"
              value={reasonCode}
              onChange={(e) => setReasonCode(e.target.value)}
              options={[
                { value: 'defective_inbound', label: 'Defective Inbound' },
                { value: 'damaged_in_transit', label: 'Damaged in Transit' },
                { value: 'expired_stock', label: 'Expired Stock' },
                { value: 'quality_rejection', label: 'Quality Rejection' },
              ]}
            />
          </FormField>
          <FormField id="sr-create-product" label="Product / SKU" required>
            <Select
              id="sr-create-product"
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              options={products.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` }))}
            />
          </FormField>
          <FormField id="sr-create-location" label="Source Location" required>
            <Select
              id="sr-create-location"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              options={locations.map((l) => ({ value: l.id, label: `${l.locationCode} (${l.locationType})` }))}
            />
          </FormField>
          <FormField id="sr-create-state" label="Stock State" required>
            <Select
              id="sr-create-state"
              value={stockState}
              onChange={(e) => setStockState(e.target.value as 'available' | 'quarantined' | 'blocked' | 'damaged')}
              options={[
                { value: 'quarantined', label: 'Quarantined' },
                { value: 'damaged', label: 'Damaged' },
                { value: 'blocked', label: 'Blocked' },
                { value: 'available', label: 'Available' },
              ]}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField id="sr-create-qty" label="Return Quantity" required>
              <Input id="sr-create-qty" type="number" min="0.01" step="0.01" value={qtyBase} onChange={(e) => setQtyBase(e.target.value)} required />
            </FormField>
            <FormField id="sr-create-cost" label="Unit Cost (INR)" required>
              <Input id="sr-create-cost" type="number" min="0" step="0.01" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} required />
            </FormField>
          </div>
          <FormField id="sr-create-notes" label="Notes">
            <Input id="sr-create-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={submitting}>Create Supplier Return</Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
