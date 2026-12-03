import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal, Plus } from 'lucide-react';
import { WH02_WRITE_ROLES, type Client, type ClientStatus, type TaxIdType } from '@ops/contracts';
import {
  Button,
  ConfirmationDialog,
  DataTable,
  Drawer,
  DropdownMenu,
  FormField,
  IconButton,
  Input,
  Pagination,
  Select,
  StatusBadge,
  TableToolbar,
  Textarea,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { changeClientStatus, createClient, listClients } from '../../services/wh02Client.js';

const CLIENT_STATUS_TONE: Record<ClientStatus, StatusTone> = {
  onboarding: 'info',
  active: 'success',
  suspended: 'warning',
  offboarded: 'danger',
};

export function ClientsListPage() {
  const { pushToast } = useToast();
  const { hasAnyRole } = useAuth();
  const canWrite = hasAnyRole(WH02_WRITE_ROLES);
  const [items, setItems] = useState<Client[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [legalName, setLegalName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [taxCountry, setTaxCountry] = useState('IN');
  const [taxIdType, setTaxIdType] = useState<TaxIdType>('IN_GSTIN');
  const [taxIdentifier, setTaxIdentifier] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [currency, setCurrency] = useState('INR');

  // Status Confirmation
  const [statusTarget, setStatusTarget] = useState<{
    client: Client;
    nextStatus: ClientStatus;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listClients({
        page,
        pageSize: 25,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(statusFilter ? { status: statusFilter as ClientStatus } : {}),
      });
      setItems(res.items);
      setTotalPages(res.pagination.totalPages);
      setTotalItems(res.pagination.totalItems);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load clients.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      await createClient({
        code,
        legalName,
        displayName,
        taxCountry: taxCountry || null,
        taxIdType,
        taxIdentifier: taxIdentifier.trim() ? taxIdentifier : null,
        billingEmail,
        billingAddress,
        currency,
      });
      pushToast({ title: 'Client created', description: `${code.toUpperCase()} is in onboarding.`, tone: 'success' });
      setCreateOpen(false);
      setCode('');
      setLegalName('');
      setDisplayName('');
      setTaxIdentifier('');
      setBillingEmail('');
      setBillingAddress('');
      await load();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to create client.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmStatus = async () => {
    if (!statusTarget) return;
    try {
      await changeClientStatus(statusTarget.client.id, {
        status: statusTarget.nextStatus,
        reason: `Status changed to ${statusTarget.nextStatus} via Clients list.`,
      });
      pushToast({
        title: 'Client status updated',
        description: `${statusTarget.client.code} is now ${statusTarget.nextStatus}.`,
        tone: 'success',
      });
      setStatusTarget(null);
      await load();
    } catch (err: unknown) {
      pushToast({
        title: 'Status update blocked',
        description: err instanceof Error ? err.message : 'Action failed.',
        tone: 'danger',
      });
      setStatusTarget(null);
    }
  };

  const columns: ColumnDef<Client>[] = [
    {
      key: 'code',
      header: 'Code',
      render: (r) => (
        <Link
          to={`/clients/${r.id}`}
          style={{
            fontWeight: 600,
            fontFamily: 'var(--font-mono)',
            color: 'var(--color-primary)',
            textDecoration: 'none',
          }}
        >
          {r.code}
        </Link>
      ),
    },
    { key: 'displayName', header: 'Client Name', render: (r) => r.displayName },
    { key: 'legalName', header: 'Legal Entity', render: (r) => r.legalName },
    { key: 'currency', header: 'Currency', render: (r) => r.currency },
    { key: 'allocations', header: 'Warehouses', numeric: true, render: (r) => r.allocationCount ?? 0 },
    {
      key: 'contracts',
      header: 'Active Contracts',
      numeric: true,
      render: (r) => r.activeContractCount ?? 0,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={CLIENT_STATUS_TONE[r.status]}>{r.status}</StatusBadge>,
    },
    ...(canWrite
      ? [
        {
          key: 'actions',
          header: '',
          render: (r: Client) => (
            <DropdownMenu
              trigger={
                <IconButton label={`Actions for ${r.code}`} size="sm">
                  <MoreHorizontal size={16} />
                </IconButton>
              }
              items={[
                {
                  id: 'activate',
                  label: 'Activate',
                  disabled: r.status === 'active' || r.status === 'offboarded',
                  onSelect: () => setStatusTarget({ client: r, nextStatus: 'active' }),
                },
                {
                  id: 'suspend',
                  label: 'Suspend',
                  disabled: r.status !== 'active',
                  onSelect: () => setStatusTarget({ client: r, nextStatus: 'suspended' }),
                },
                {
                  id: 'offboard',
                  label: 'Offboard',
                  destructive: true,
                  disabled: r.status === 'offboarded',
                  onSelect: () => setStatusTarget({ client: r, nextStatus: 'offboarded' }),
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
      title="Clients & Contracts"
      subtitle="Manage 3PL client profiles, warehouse allocations, contracts, and versioned rate cards."
      breadcrumbs={[{ label: 'Operations' }, { label: 'Client & Contract Management' }]}
      workspaceContext="Client & Contract Management"
      {...(canWrite
        ? {
          headerActions: (
            <Button
              variant="primary"
              size="md"
              leftIcon={<Plus size={16} />}
              onClick={() => setCreateOpen(true)}
            >
              Create Client
            </Button>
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
        searchPlaceholder="Search client code or name..."
        filters={
          <Select
            aria-label="Filter by client status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'onboarding', label: 'Onboarding' },
              { value: 'active', label: 'Active' },
              { value: 'suspended', label: 'Suspended' },
              { value: 'offboarded', label: 'Offboarded' },
            ]}
          />
        }
      />

      <DataTable
        columns={columns}
        rows={items}
        getRowKey={(r) => r.id}
        loading={loading}
        {...(error ? { error } : {})}
        onRetry={() => void load()}
        emptyTitle="No clients onboarded"
        emptyDescription="Create a client profile to allocate warehouse space and define contracts."
      />

      <Pagination page={page} totalPages={totalPages} totalItems={totalItems} onPageChange={setPage} />

      <Drawer open={createOpen} title="Create Client" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleCreate(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {formError ? <div className="ops-error-text" role="alert">{formError}</div> : null}
          <FormField id="c-code" label="Client Code" required helperText="e.g. ACME-IN">
            <Input id="c-code" required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ACME-IN" />
          </FormField>
          <FormField id="c-display" label="Display Name" required>
            <Input id="c-display" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="ACME India" />
          </FormField>
          <FormField id="c-legal" label="Legal Entity Name" required>
            <Input id="c-legal" required value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder="ACME India Pvt Ltd" />
          </FormField>
          <div className="grid-2">
            <FormField id="c-country" label="Tax Country">
              <Input id="c-country" maxLength={2} value={taxCountry} onChange={(e) => setTaxCountry(e.target.value.toUpperCase())} />
            </FormField>
            <FormField id="c-currency" label="Currency" required>
              <Input id="c-currency" maxLength={3} required value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField id="c-tax-type" label="Tax ID Type">
              <Select
                id="c-tax-type"
                value={taxIdType}
                onChange={(e) => setTaxIdType(e.target.value as TaxIdType)}
                options={[
                  { value: 'IN_GSTIN', label: 'India GSTIN' },
                  { value: 'IN_PAN', label: 'India PAN' },
                  { value: 'VAT', label: 'VAT' },
                  { value: 'EIN', label: 'EIN' },
                  { value: 'OTHER', label: 'Other' },
                ]}
              />
            </FormField>
            <FormField
              id="c-tax-id"
              label="Tax Identifier"
              helperText={taxIdType === 'IN_GSTIN' ? '15-char format (e.g. 27AAAPA1234A1Z5)' : 'Optional'}
            >
              <Input id="c-tax-id" value={taxIdentifier} onChange={(e) => setTaxIdentifier(e.target.value.toUpperCase())} />
            </FormField>
          </div>
          <FormField id="c-email" label="Billing Email" required>
            <Input id="c-email" type="email" required value={billingEmail} onChange={(e) => setBillingEmail(e.target.value)} />
          </FormField>
          <FormField id="c-addr" label="Billing Address" required>
            <Textarea id="c-addr" required value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={submitting}>Create Client</Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={Boolean(statusTarget)}
        title={`Set client ${statusTarget?.client.code ?? ''} to ${statusTarget?.nextStatus ?? ''}?`}
        description="Client status changes are logged in the immutable audit trail."
        destructive={statusTarget?.nextStatus === 'offboarded'}
        confirmLabel="Confirm"
        onConfirm={() => void handleConfirmStatus()}
        onCancel={() => setStatusTarget(null)}
      />
    </AppShell>
  );
}
