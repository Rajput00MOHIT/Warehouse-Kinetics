import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { WH06_MANAGE_ROLES } from '@ops/contracts';
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  Drawer,
  FormField,
  Input,
  Select,
  StatusBadge,
  Tabs,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { useWarehouse } from '../../app/WarehouseContext.js';
import { ClientLookup, WarehouseLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { apiFetch } from '../../services/apiClient.js';
import { listProducts } from '../../services/wh03Client.js';

interface KitBomItem {
  id: string;
  clientId: string;
  clientName?: string;
  parentProductId: string;
  parentSku?: string;
  parentName?: string;
  name: string;
  components: Array<{
    id: string;
    componentProductId: string;
    componentSku?: string;
    componentName?: string;
    qtyPerKit: number;
  }>;
}

interface VasWorkOrderItem {
  id: string;
  workOrderNumber: string;
  warehouseId: string;
  warehouseCode?: string;
  clientId: string;
  clientName?: string;
  workType: 'kit_assembly' | 'relabeling' | 'bundling' | 'custom_vas';
  parentProductId: string | null;
  parentSku?: string | null;
  quantity: number;
  status: 'draft' | 'in_progress' | 'completed' | 'cancelled';
  notes: string | null;
  completedAt: string | null;
  createdAt: string;
}

export function VasWorkspacePage() {
  const { hasAnyRole } = useAuth();
  const { selectedWarehouseId } = useWarehouse();
  const { pushToast } = useToast();
  const canManage = hasAnyRole(WH06_MANAGE_ROLES);

  const [tab, setTab] = useState<'orders' | 'boms'>('orders');
  const [orders, setOrders] = useState<VasWorkOrderItem[]>([]);
  const [boms, setBoms] = useState<KitBomItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [woOpen, setWoOpen] = useState(false);
  const [woWarehouseId, setWoWarehouseId] = useState(selectedWarehouseId || '');
  const [woClientId, setWoClientId] = useState('');
  const [woType, setWoType] = useState<'kit_assembly' | 'relabeling' | 'bundling' | 'custom_vas'>('kit_assembly');
  const [woParentProductId, setWoParentProductId] = useState('');
  const [woQty, setWoQty] = useState('1');
  const [woNotes, setWoNotes] = useState('');
  const [clientProducts, setClientProducts] = useState<Array<{ id: string; skuCode: string; name: string }>>([]);

  const [bomOpen, setBomOpen] = useState(false);
  const [bomClientId, setBomClientId] = useState('');
  const [bomName, setBomName] = useState('');
  const [bomParentId, setBomParentId] = useState('');
  const [bomCompId, setBomCompId] = useState('');
  const [bomCompQty, setBomCompQty] = useState('1');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = selectedWarehouseId ? `?warehouseId=${encodeURIComponent(selectedWarehouseId)}` : '';
      const [woRes, bomRes] = await Promise.all([
        apiFetch<{ items: VasWorkOrderItem[] }>(`/api/v1/vas/work-orders${qs}`),
        apiFetch<{ items: KitBomItem[] }>('/api/v1/vas/boms'),
      ]);
      setOrders(woRes.items);
      setBoms(bomRes.items);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Load Failed',
        description: err instanceof Error ? err.message : 'Unable to load VAS workspace',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedWarehouseId, pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const cid = woClientId || bomClientId;
    if (!cid) {
      setClientProducts([]);
      return;
    }
    listProducts({ clientId: cid, status: 'active', pageSize: 100 })
      .then((res) => setClientProducts(res.items.map((p) => ({ id: p.id, skuCode: p.skuCode, name: p.name }))))
      .catch(() => setClientProducts([]));
  }, [woClientId, bomClientId]);

  async function handleCreateWo(e: FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/vas/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: woWarehouseId || selectedWarehouseId,
          clientId: woClientId,
          workType: woType,
          parentProductId: woParentProductId || null,
          quantity: Number(woQty),
          notes: woNotes.trim() || null,
        }),
      });
      pushToast({ tone: 'success', title: 'VAS Work Order Created' });
      setWoOpen(false);
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Create Failed',
        description: err instanceof Error ? err.message : 'Unable to create work order',
      });
    }
  }

  async function handleCompleteWo(id: string) {
    try {
      setBusyId(id);
      await apiFetch(`/api/v1/vas/work-orders/${id}/complete`, { method: 'POST', body: JSON.stringify({}) });
      pushToast({
        tone: 'success',
        title: 'VAS Completed & Billed',
        description: 'Stock updated (if kit BOM) and WH-13 VAS billable event emitted.',
      });
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Completion Failed',
        description: err instanceof Error ? err.message : 'Unable to complete work order',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateBom(e: FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/vas/boms', {
        method: 'POST',
        body: JSON.stringify({
          clientId: bomClientId,
          parentProductId: bomParentId,
          name: bomName.trim(),
          components: [{ componentProductId: bomCompId, qtyPerKit: Number(bomCompQty) }],
        }),
      });
      pushToast({ tone: 'success', title: 'Kit BOM Saved' });
      setBomOpen(false);
      await loadAll();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Save Failed',
        description: err instanceof Error ? err.message : 'Unable to save Kit BOM',
      });
    }
  }

  const woColumns: ColumnDef<VasWorkOrderItem>[] = [
    {
      key: 'num',
      header: 'Work Order',
      render: (r) => (
        <div>
          <div className="font-mono font-semibold">{r.workOrderNumber}</div>
          <div className="text-xs text-slate-500">{r.warehouseCode} · {r.clientName}</div>
        </div>
      ),
    },
    { key: 'type', header: 'Type', render: (r) => <StatusBadge tone="info">{r.workType}</StatusBadge> },
    { key: 'sku', header: 'Parent SKU', render: (r) => r.parentSku ?? '—' },
    { key: 'qty', header: 'Qty', render: (r) => r.quantity },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={r.status === 'completed' ? 'success' : r.status === 'cancelled' ? 'danger' : 'warning'}>
          {r.status}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        canManage && r.status !== 'completed' && r.status !== 'cancelled' ? (
          <Button size="sm" variant="primary" loading={busyId === r.id} onClick={() => void handleCompleteWo(r.id)}>
            Complete & Bill
          </Button>
        ) : null,
    },
  ];

  const bomColumns: ColumnDef<KitBomItem>[] = [
    { key: 'name', header: 'BOM Name', render: (b) => b.name },
    { key: 'client', header: 'Client', render: (b) => b.clientName ?? b.clientId },
    { key: 'parent', header: 'Parent Kit SKU', render: (b) => `${b.parentSku ?? ''} ${b.parentName ?? ''}` },
    {
      key: 'comps',
      header: 'Components',
      render: (b) => b.components.map((c) => `${c.componentSku} ×${c.qtyPerKit}`).join(', '),
    },
  ];

  return (
    <AppShell
      title="Kitting & Value-Added Services (VAS)"
      subtitle="Manage Kit BOMs, assembly/relabeling work orders, and automatic WH-13 VAS billing."
      breadcrumbs={[{ label: 'Operations', href: '/inventory' }, { label: 'Kitting & VAS' }]}
      headerActions={
        canManage ? (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setBomOpen(true)}>New Kit BOM</Button>
            <Button variant="primary" onClick={() => setWoOpen(true)}>New VAS Work Order</Button>
          </div>
        ) : null
      }
    >
      <Tabs
        activeId={tab}
        onChange={(k) => setTab(k as 'orders' | 'boms')}
        items={[
          { id: 'orders', label: `Work Orders (${orders.length})` },
          { id: 'boms', label: `Kit BOMs (${boms.length})` },
        ]}
      />

      {tab === 'orders' ? (
        <Card>
          <CardHeader title="VAS Work Orders" />
          <CardBody>
            <DataTable
              columns={woColumns}
              rows={orders}
              getRowKey={(r) => r.id}
              loading={loading}
              emptyTitle="No VAS work orders yet"
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <CardHeader title="Kit Bills of Materials (BOMs)" />
          <CardBody>
            <DataTable
              columns={bomColumns}
              rows={boms}
              getRowKey={(b) => b.id}
              loading={loading}
              emptyTitle="No Kit BOMs configured"
            />
          </CardBody>
        </Card>
      )}

      <Drawer open={woOpen} onClose={() => setWoOpen(false)} title="New VAS Work Order">
        <form onSubmit={(e) => void handleCreateWo(e)} className="stack-form">
          <FormField id="vas-wh" label="Warehouse" required>
            <WarehouseLookup id="vas-wh" value={woWarehouseId} onChange={setWoWarehouseId} />
          </FormField>
          <FormField id="vas-cl" label="Client" required>
            <ClientLookup id="vas-cl" value={woClientId} onChange={setWoClientId} />
          </FormField>
          <FormField id="vas-type" label="Work Type" required>
            <Select
              id="vas-type"
              value={woType}
              onChange={(e) => setWoType(e.target.value as VasWorkOrderItem['workType'])}
              options={[
                { value: 'kit_assembly', label: 'Kit Assembly' },
                { value: 'bundling', label: 'Bundling' },
                { value: 'relabeling', label: 'Relabeling / Stickering' },
                { value: 'custom_vas', label: 'Custom VAS' },
              ]}
            />
          </FormField>
          {clientProducts.length > 0 ? (
            <FormField id="vas-prod" label="Target / Kit Product (Optional)">
              <Select
                id="vas-prod"
                value={woParentProductId}
                onChange={(e) => setWoParentProductId(e.target.value)}
                options={[
                  { value: '', label: 'None / General VAS' },
                  ...clientProducts.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` })),
                ]}
              />
            </FormField>
          ) : null}
          <FormField id="vas-qty" label="Quantity (Units)" required>
            <Input id="vas-qty" type="number" min={1} value={woQty} onChange={(e) => setWoQty(e.target.value)} required />
          </FormField>
          <FormField id="vas-notes" label="Notes">
            <Input id="vas-notes" value={woNotes} onChange={(e) => setWoNotes(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setWoOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Work Order</Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={bomOpen} onClose={() => setBomOpen(false)} title="Create / Update Kit BOM">
        <form onSubmit={(e) => void handleCreateBom(e)} className="stack-form">
          <FormField id="bom-cl" label="Client" required>
            <ClientLookup id="bom-cl" value={bomClientId} onChange={setBomClientId} />
          </FormField>
          <FormField id="bom-name" label="BOM Name" required>
            <Input id="bom-name" value={bomName} onChange={(e) => setBomName(e.target.value)} required />
          </FormField>
          <FormField id="bom-parent" label="Parent Kit SKU" required>
            <Select
              id="bom-parent"
              value={bomParentId}
              onChange={(e) => setBomParentId(e.target.value)}
              options={[
                { value: '', label: 'Select parent product...' },
                ...clientProducts.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` })),
              ]}
            />
          </FormField>
          <FormField id="bom-comp" label="Component SKU" required>
            <Select
              id="bom-comp"
              value={bomCompId}
              onChange={(e) => setBomCompId(e.target.value)}
              options={[
                { value: '', label: 'Select component product...' },
                ...clientProducts.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` })),
              ]}
            />
          </FormField>
          <FormField id="bom-qty" label="Component Qty per Kit" required>
            <Input id="bom-qty" type="number" min={1} value={bomCompQty} onChange={(e) => setBomCompQty(e.target.value)} required />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBomOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save BOM</Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
