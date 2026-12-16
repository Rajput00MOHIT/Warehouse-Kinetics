import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { MoreHorizontal, Plus } from 'lucide-react';
import {
  WH02_APPROVE_ROLES,
  WH02_WRITE_ROLES,
  type AllocationOwnershipRule,
  type AuditLog,
  type BillingFrequency,
  type ChargeCategory,
  type Client,
  type ClientContact,
  type ClientContactRole,
  type ClientContract,
  type ClientReadinessReport,
  type ClientWarehouseAllocation,
  type ContractStatus,
  type RateBillingUnit,
  type Warehouse,
} from '@ops/contracts';
import {
  Button,
  ConfirmationDialog,
  DataTable,
  Drawer,
  DropdownMenu,
  ErrorState,
  FormField,
  IconButton,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  Tabs,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { listWarehouses } from '../../services/wh01Client.js';
import {
  addClientContact,
  addContractRateRule,
  allocateClientWarehouse,
  amendClientContract,
  approveClientContract,
  changeClientStatus,
  createClientContract,
  deactivateClientAllocation,
  getClient,
  getClientReadiness,
  listClientAllocations,
  listClientAuditLogs,
  listClientContacts,
  listClientContracts,
  submitClientContract,
  terminateClientContract,
} from '../../services/wh02Client.js';

const CONTRACT_TONE: Record<ContractStatus, StatusTone> = {
  draft: 'neutral',
  pending_approval: 'warning',
  active: 'success',
  superseded: 'neutral',
  expired: 'warning',
  terminated: 'danger',
};

export function ClientDetailPage() {
  const { clientId = '' } = useParams();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canWrite = hasAnyRole(WH02_WRITE_ROLES);
  const canApprove = hasAnyRole(WH02_APPROVE_ROLES);

  const [client, setClient] = useState<Client | null>(null);
  const [readiness, setReadiness] = useState<ClientReadinessReport | null>(null);
  const [contacts, setContacts] = useState<ClientContact[]>([]);
  const [allocations, setAllocations] = useState<ClientWarehouseAllocation[]>([]);
  const [contracts, setContracts] = useState<ClientContract[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [activeTab, setActiveTab] = useState('contracts');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Allocate Warehouse Drawer
  const [allocOpen, setAllocOpen] = useState(false);
  const [allocWhId, setAllocWhId] = useState('');
  const [allocRule, setAllocRule] = useState<AllocationOwnershipRule>('shared_allowed');

  // Contact Drawer
  const [contactOpen, setContactOpen] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactRole, setContactRole] = useState<ClientContactRole>('operations');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  // Create Contract Drawer
  const [contractOpen, setContractOpen] = useState(false);
  const [cntWhId, setCntWhId] = useState('');
  const [cntNumber, setCntNumber] = useState('');
  const [cntEffective, setCntEffective] = useState('2026-01-01');
  const [cntExpiry, setCntExpiry] = useState('');
  const [cntFreq, setCntFreq] = useState<BillingFrequency>('monthly');
  const [cntFreeDays, setCntFreeDays] = useState('0');
  const [cntMinBill, setCntMinBill] = useState('0');
  const [cntRuleActivity, setCntRuleActivity] = useState('pallet_storage');
  const [cntRuleRate, setCntRuleRate] = useState('45');

  // Add Rate Rule Drawer
  const [ruleContractId, setRuleContractId] = useState<string | null>(null);
  const [ruleCategory, setRuleCategory] = useState<ChargeCategory>('handling');
  const [ruleActivity, setRuleActivity] = useState('');
  const [ruleUnit, setRuleUnit] = useState<RateBillingUnit>('carton');
  const [ruleRate, setRuleRate] = useState('10');

  // Terminate Confirm
  const [terminateTarget, setTerminateTarget] = useState<ClientContract | null>(null);

  const loadAll = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    setError(null);
    try {
      const [c, rd, ctRes, alRes, cntRes, auRes, whRes] = await Promise.all([
        getClient(clientId),
        getClientReadiness(clientId),
        listClientContacts(clientId),
        listClientAllocations(clientId),
        listClientContracts(clientId),
        listClientAuditLogs(clientId),
        listWarehouses({ page: 1, pageSize: 100 }),
      ]);
      setClient(c);
      setReadiness(rd);
      setContacts(ctRes.items);
      setAllocations(alRes.items);
      setContracts(cntRes.items);
      setAuditLogs(auRes.items);
      setWarehouses(whRes.items);
      if (whRes.items[0] && !allocWhId) setAllocWhId(whRes.items[0].id);
      if (alRes.items[0] && !cntWhId) setCntWhId(alRes.items[0].warehouseId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load client.');
    } finally {
      setLoading(false);
    }
  }, [clientId, allocWhId, cntWhId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAllocate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await allocateClientWarehouse(clientId, { warehouseId: allocWhId, ownershipRule: allocRule });
      pushToast({ title: 'Warehouse allocated', tone: 'success' });
      setAllocOpen(false);
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        title: 'Allocation failed',
        description: err instanceof Error ? err.message : 'Error',
        tone: 'danger',
      });
    }
  };

  const handleAddContact = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await addClientContact(clientId, {
        name: contactName,
        role: contactRole,
        email: contactEmail,
        phone: contactPhone || null,
        isPrimary: contacts.length === 0,
      });
      pushToast({ title: 'Contact added', tone: 'success' });
      setContactOpen(false);
      setContactName('');
      setContactEmail('');
      setContactPhone('');
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        title: 'Failed to add contact',
        description: err instanceof Error ? err.message : 'Error',
        tone: 'danger',
      });
    }
  };

  const handleCreateContract = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await createClientContract(clientId, {
        warehouseId: cntWhId,
        contractNumber: cntNumber,
        effectiveDate: cntEffective,
        expiryDate: cntExpiry || null,
        billingFrequency: cntFreq,
        freeStorageDays: Number(cntFreeDays) || 0,
        minimumBillingAmount: Number(cntMinBill) || 0,
        rules: [
          {
            chargeCategory: 'storage',
            activityType: cntRuleActivity,
            billingUnit: 'pallet_day',
            rateAmount: Number(cntRuleRate) || 0,
          },
        ],
      });
      pushToast({ title: 'Draft contract created', tone: 'success' });
      setContractOpen(false);
      setCntNumber('');
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        title: 'Failed to create contract',
        description: err instanceof Error ? err.message : 'Error',
        tone: 'danger',
      });
    }
  };

const STANDARD_3PL_RATE_RULES: Array<{
  chargeCategory: ChargeCategory;
  activityType: string;
  billingUnit: RateBillingUnit;
  rateAmount: number;
}> = [
  { chargeCategory: 'handling', activityType: 'inbound_receiving', billingUnit: 'unit', rateAmount: 5 },
  { chargeCategory: 'handling', activityType: 'putaway', billingUnit: 'unit', rateAmount: 4 },
  { chargeCategory: 'storage', activityType: 'storage_daily_bin', billingUnit: 'bin_day', rateAmount: 25 },
  { chargeCategory: 'storage', activityType: 'storage_daily_unit', billingUnit: 'unit', rateAmount: 1 },
  { chargeCategory: 'handling', activityType: 'picking', billingUnit: 'unit', rateAmount: 6 },
  { chargeCategory: 'packaging', activityType: 'packing_carton', billingUnit: 'carton', rateAmount: 15 },
  { chargeCategory: 'handling', activityType: 'dispatch_order', billingUnit: 'order', rateAmount: 35 },
  { chargeCategory: 'special', activityType: 'return_intake', billingUnit: 'unit', rateAmount: 10 },
  { chargeCategory: 'special', activityType: 'vas_manual', billingUnit: 'unit', rateAmount: 20 },
];

  const handleApplyStandardRateCard = async (contract: ClientContract) => {
    const existing = new Set((contract.rules ?? []).map((r) => r.activityType));
    const missing = STANDARD_3PL_RATE_RULES.filter((r) => !existing.has(r.activityType));
    if (missing.length === 0) {
      pushToast({ title: 'All standard rate rules already exist', tone: 'info' });
      return;
    }
    let added = 0;
    for (const rule of missing) {
      try {
        await addContractRateRule(clientId, contract.id, rule);
        added += 1;
      } catch {
        // skip conflicting rule
      }
    }
    pushToast({
      title: 'Standard 3PL rate card applied',
      description: `Added ${added} rate rule(s) to ${contract.contractNumber}.`,
      tone: 'success',
    });
    await loadAll();
  };

  const handleAddRule = async (e: FormEvent) => {
    e.preventDefault();
    if (!ruleContractId) return;
    try {
      await addContractRateRule(clientId, ruleContractId, {
        chargeCategory: ruleCategory,
        activityType: ruleActivity,
        billingUnit: ruleUnit,
        rateAmount: Number(ruleRate) || 0,
      });
      pushToast({ title: 'Rate card rule added', tone: 'success' });
      setRuleContractId(null);
      setRuleActivity('');
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        title: 'Failed to add rule',
        description: err instanceof Error ? err.message : 'Error',
        tone: 'danger',
      });
    }
  };

  const handleContractAction = async (
    contract: ClientContract,
    action: 'submit' | 'approve',
  ) => {
    try {
      if (action === 'submit') await submitClientContract(clientId, contract.id);
      else await approveClientContract(clientId, contract.id);
      pushToast({ title: `Contract ${action === 'submit' ? 'submitted' : 'approved'}`, tone: 'success' });
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        title: 'Action blocked',
        description: err instanceof Error ? err.message : 'Error',
        tone: 'danger',
      });
    }
  };

  const handleTerminate = async () => {
    if (!terminateTarget) return;
    try {
      await terminateClientContract(clientId, terminateTarget.id, {
        reason: 'Terminated by authorized approver.',
      });
      pushToast({ title: 'Contract terminated', tone: 'success' });
      setTerminateTarget(null);
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        title: 'Termination failed',
        description: err instanceof Error ? err.message : 'Error',
        tone: 'danger',
      });
      setTerminateTarget(null);
    }
  };

  if (loading && !client) {
    return (
      <AppShell
        title="Client Details"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Clients', href: '/clients' }, { label: '...' }]}
      >
        <LoadingState message="Loading client profile..." />
      </AppShell>
    );
  }

  if (error || !client) {
    return (
      <AppShell
        title="Client Details"
        breadcrumbs={[{ label: 'Operations' }, { label: 'Clients', href: '/clients' }, { label: 'Error' }]}
      >
        <ErrorState description={error ?? 'Client not found.'} onAction={() => void loadAll()} />
      </AppShell>
    );
  }

  const contractColumns: ColumnDef<ClientContract>[] = [
    { key: 'number', header: 'Contract #', render: (r) => <code>{r.contractNumber}</code> },
    { key: 'wh', header: 'Warehouse', render: (r) => r.warehouseCode ?? r.warehouseId },
    { key: 'ver', header: 'Ver', numeric: true, render: (r) => `v${r.version}` },
    {
      key: 'dates',
      header: 'Effective Window',
      render: (r) => `${r.effectiveDate} → ${r.expiryDate ?? 'Open'}`,
    },
    { key: 'rules', header: 'Rate Rules', numeric: true, render: (r) => r.rules?.length ?? 0 },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={CONTRACT_TONE[r.status]}>{r.status}</StatusBadge>,
    },
    ...(canWrite || canApprove
      ? [
          {
            key: 'actions',
            header: '',
            render: (r: ClientContract) => (
              <DropdownMenu
                trigger={
                  <IconButton label={`Actions for ${r.contractNumber}`} size="sm">
                    <MoreHorizontal size={16} />
                  </IconButton>
                }
                items={[
                  {
                    id: 'add-rule',
                    label: 'Add Rate Rule',
                    disabled: !canWrite || r.status !== 'draft',
                    onSelect: () => setRuleContractId(r.id),
                  },
                  {
                    id: 'apply-std-rates',
                    label: 'Apply Standard 3PL Rate Card',
                    disabled: !canWrite || r.status !== 'draft',
                    onSelect: () => void handleApplyStandardRateCard(r),
                  },
                  {
                    id: 'submit',
                    label: 'Submit for Approval',
                    disabled: !canWrite || r.status !== 'draft',
                    onSelect: () => void handleContractAction(r, 'submit'),
                  },
                  {
                    id: 'approve',
                    label:
                      r.status === 'pending_approval' && r.createdBy === user?.id
                        ? 'Approve & Activate (Needs another approver)'
                        : 'Approve & Activate',
                    disabled:
                      !canApprove || r.status !== 'pending_approval' || r.createdBy === user?.id,
                    onSelect: () => void handleContractAction(r, 'approve'),
                  },
                  {
                    id: 'amend',
                    label: 'Amend (New Version)',
                    disabled: !canWrite || r.status !== 'active',
                    onSelect: () => {
                      void amendClientContract(clientId, r.id, {
                        effectiveDate: new Date().toISOString().slice(0, 10),
                        reason: 'Commercial amendment from UI',
                      })
                        .then((created) => {
                          pushToast({
                            title: `Draft ${created.contractNumber} (v${created.version}) created`,
                            tone: 'success',
                          });
                          return loadAll();
                        })
                        .catch((err) =>
                          pushToast({
                            title: 'Amendment failed',
                            description: err instanceof Error ? err.message : 'Unable to amend.',
                            tone: 'danger',
                          }),
                        );
                    },
                  },
                  {
                    id: 'terminate',
                    label: 'Terminate',
                    destructive: true,
                    disabled: !canApprove || r.status !== 'active',
                    onSelect: () => setTerminateTarget(r),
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
      title={`${client.code} — ${client.displayName}`}
      subtitle={`${client.legalName} · ${client.currency} · ${client.taxIdType ?? 'Tax ID'}: ${client.taxIdentifier ?? 'Not provided'}`}
      breadcrumbs={[
        { label: 'Operations' },
        { label: 'Clients & Contracts', href: '/clients' },
        { label: client.code },
      ]}
      workspaceContext="Client & Contract Management"
      {...(canWrite
        ? {
            headerActions: (
              <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Plus size={14} />}
                  onClick={() => setAllocOpen(true)}
                >
                  Allocate Warehouse
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Plus size={14} />}
                  onClick={() => setContactOpen(true)}
                >
                  Add Contact
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Plus size={14} />}
                  onClick={() => setContractOpen(true)}
                >
                  New Contract
                </Button>
              </div>
            ),
          }
        : {})}
    >
      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          { id: 'contracts', label: `Contracts & Rate Cards (${contracts.length})` },
          { id: 'allocations', label: `Warehouse Allocations (${allocations.length})` },
          { id: 'contacts', label: `Contacts (${contacts.length})` },
          {
            id: 'readiness',
            label: `Onboarding Readiness (${readiness ? (readiness.canActivate ? 'Ready' : `${readiness.blockingCount} Blocker`) : '...'})`,
          },
          { id: 'audit', label: `Audit Log (${auditLogs.length})` },
        ]}
      />

      {activeTab === 'contracts' ? (
        <DataTable
          columns={contractColumns}
          rows={contracts}
          getRowKey={(r) => r.id}
          emptyTitle="No contracts created"
          emptyDescription="Allocate a warehouse first, then create a draft contract with rate rules."
        />
      ) : null}

      {activeTab === 'allocations' ? (
        <DataTable
          columns={[
            { key: 'wh', header: 'Warehouse', render: (r) => `${r.warehouseCode ?? ''} — ${r.warehouseName ?? r.warehouseId}` },
            { key: 'rule', header: 'Ownership Rule', render: (r) => r.ownershipRule },
            {
              key: 'active',
              header: 'Status',
              render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
            },
            ...(canWrite
              ? [
                  {
                    key: 'actions',
                    header: '',
                    render: (r: ClientWarehouseAllocation) =>
                      r.isActive ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            void deactivateClientAllocation(clientId, r.warehouseId, 'Deactivated from client allocations tab')
                              .then(() => {
                                pushToast({ title: 'Allocation deactivated', tone: 'success' });
                                return loadAll();
                              })
                              .catch((err) =>
                                pushToast({
                                  title: 'Cannot deactivate allocation',
                                  description: err instanceof Error ? err.message : 'Error',
                                  tone: 'danger',
                                }),
                              );
                          }}
                        >
                          Deactivate
                        </Button>
                      ) : null,
                  },
                ]
              : []),
          ]}
          rows={allocations}
          getRowKey={(r) => r.id}
          emptyTitle="No warehouse allocations"
          emptyDescription="Allocate this client to one or more warehouses before activating."
        />
      ) : null}

      {activeTab === 'readiness' && readiness ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', marginTop: 'var(--space-4)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <StatusBadge tone={readiness.canActivate ? 'success' : 'danger'}>
                {readiness.canActivate ? 'Ready for Go-Live' : `${readiness.blockingCount} Blocker(s)`}
              </StatusBadge>
              <StatusBadge tone="neutral">{`${readiness.warningCount} Warning(s)`}</StatusBadge>
              <StatusBadge tone="neutral">{`${readiness.informationalCount} Info`}</StatusBadge>
            </div>
            {canWrite && client.status === 'onboarding' ? (
              <Button
                variant="primary"
                size="sm"
                disabled={!readiness.canActivate}
                onClick={async () => {
                  try {
                    await changeClientStatus(clientId, {
                      status: 'active',
                      reason: 'Onboarding readiness verified — Go-Live approved',
                    });
                    pushToast({ title: 'Client activated for Go-Live', tone: 'success' });
                    await loadAll();
                  } catch (err) {
                    pushToast({
                      title: 'Activation failed',
                      description: err instanceof Error ? err.message : 'Unable to activate client.',
                      tone: 'danger',
                    });
                  }
                }}
              >
                Approve Go-Live (Activate)
              </Button>
            ) : null}
          </div>
          <DataTable
            columns={[
              { key: 'severity', header: 'Severity', render: (r) => <StatusBadge tone={r.severity === 'blocking' ? 'danger' : r.severity === 'warning' ? 'warning' : 'neutral'}>{r.severity}</StatusBadge> },
              { key: 'category', header: 'Stage', render: (r) => r.category },
              { key: 'message', header: 'Finding', render: (r) => r.message },
              { key: 'fix', header: 'Recommended Action', render: (r) => r.recommendedCorrection },
            ]}
            rows={readiness.issues}
            getRowKey={(r) => r.code}
            emptyTitle="100% Onboarding Readiness"
            emptyDescription="All commercial, allocation, rate card, contact, and SKU prerequisites are met."
          />
        </div>
      ) : null}

      {activeTab === 'contacts' ? (
        <DataTable
          columns={[
            { key: 'name', header: 'Name', render: (r) => r.name },
            { key: 'role', header: 'Role', render: (r) => r.role },
            { key: 'email', header: 'Email', render: (r) => r.email },
            { key: 'phone', header: 'Phone', render: (r) => r.phone ?? '—' },
          ]}
          rows={contacts}
          getRowKey={(r) => r.id}
          emptyTitle="No contacts added"
          emptyDescription="Add operations and billing contacts for this client."
        />
      ) : null}

      {activeTab === 'audit' ? (
        <DataTable
          columns={[
            { key: 'time', header: 'Timestamp', render: (r) => new Date(r.createdAt).toLocaleString() },
            { key: 'entity', header: 'Entity', render: (r) => r.entityType },
            { key: 'action', header: 'Action', render: (r) => <code>{r.action}</code> },
            { key: 'actor', header: 'Actor', render: (r) => `${r.actorId} (${r.actorRole})` },
            { key: 'reason', header: 'Reason', render: (r) => r.reason ?? '—' },
          ]}
          rows={auditLogs}
          getRowKey={(r) => r.id}
          emptyTitle="No audit records"
          emptyDescription="Client and contract events will appear here."
        />
      ) : null}

      {/* Allocate Warehouse Drawer */}
      <Drawer open={allocOpen} title="Allocate Warehouse" onClose={() => setAllocOpen(false)}>
        <form onSubmit={(e) => void handleAllocate(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="al-wh" label="Warehouse" required>
            <Select
              id="al-wh"
              value={allocWhId}
              onChange={(e) => setAllocWhId(e.target.value)}
              options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
            />
          </FormField>
          <FormField id="al-rule" label="Ownership Rule" required>
            <Select
              id="al-rule"
              value={allocRule}
              onChange={(e) => setAllocRule(e.target.value as AllocationOwnershipRule)}
              options={[
                { value: 'shared_allowed', label: 'Shared Allowed' },
                { value: 'dedicated_only', label: 'Dedicated Only' },
              ]}
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setAllocOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Allocation</Button>
          </div>
        </form>
      </Drawer>

      {/* Add Contact Drawer */}
      <Drawer open={contactOpen} title="Add Client Contact" onClose={() => setContactOpen(false)}>
        <form onSubmit={(e) => void handleAddContact(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="ct-name" label="Name" required>
            <Input id="ct-name" required value={contactName} onChange={(e) => setContactName(e.target.value)} />
          </FormField>
          <FormField id="ct-role" label="Role" required>
            <Select
              id="ct-role"
              value={contactRole}
              onChange={(e) => setContactRole(e.target.value as ClientContactRole)}
              options={[
                { value: 'operations', label: 'Operations' },
                { value: 'billing', label: 'Billing' },
                { value: 'admin', label: 'Admin' },
              ]}
            />
          </FormField>
          <FormField id="ct-email" label="Email" required>
            <Input id="ct-email" type="email" required value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          </FormField>
          <FormField id="ct-phone" label="Phone">
            <Input id="ct-phone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setContactOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Add Contact</Button>
          </div>
        </form>
      </Drawer>

      {/* Create Contract Drawer */}
      <Drawer open={contractOpen} title="Create Draft Contract" onClose={() => setContractOpen(false)}>
        <form onSubmit={(e) => void handleCreateContract(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="cnt-wh" label="Allocated Warehouse" required>
            <Select
              id="cnt-wh"
              value={cntWhId}
              onChange={(e) => setCntWhId(e.target.value)}
              options={allocations.map((a) => ({
                value: a.warehouseId,
                label: `${a.warehouseCode ?? a.warehouseId}`,
              }))}
            />
          </FormField>
          <FormField id="cnt-num" label="Contract Number" required>
            <Input id="cnt-num" required value={cntNumber} onChange={(e) => setCntNumber(e.target.value.toUpperCase())} placeholder="CNT-2026-001" />
          </FormField>
          <div className="grid-2">
            <FormField id="cnt-eff" label="Effective Date" required>
              <Input id="cnt-eff" type="date" required value={cntEffective} onChange={(e) => setCntEffective(e.target.value)} />
            </FormField>
            <FormField id="cnt-exp" label="Expiry Date">
              <Input id="cnt-exp" type="date" value={cntExpiry} onChange={(e) => setCntExpiry(e.target.value)} />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField id="cnt-freq" label="Billing Frequency">
              <Select
                id="cnt-freq"
                value={cntFreq}
                onChange={(e) => setCntFreq(e.target.value as BillingFrequency)}
                options={[
                  { value: 'weekly', label: 'Weekly' },
                  { value: 'biweekly', label: 'Bi-weekly' },
                  { value: 'monthly', label: 'Monthly' },
                  { value: 'custom_cycle', label: 'Custom Cycle' },
                ]}
              />
            </FormField>
            <FormField id="cnt-free" label="Free Storage Days">
              <Input id="cnt-free" type="number" min={0} value={cntFreeDays} onChange={(e) => setCntFreeDays(e.target.value)} />
            </FormField>
          </div>
          <FormField id="cnt-min" label={`Minimum Billing (${client.currency})`}>
            <Input id="cnt-min" type="number" min={0} value={cntMinBill} onChange={(e) => setCntMinBill(e.target.value)} />
          </FormField>
          <div className="grid-2">
            <FormField id="cnt-act" label="Initial Storage Activity">
              <Input id="cnt-act" required value={cntRuleActivity} onChange={(e) => setCntRuleActivity(e.target.value)} />
            </FormField>
            <FormField id="cnt-rate" label="Rate / Pallet-Day">
              <Input id="cnt-rate" type="number" min={0} step="0.01" required value={cntRuleRate} onChange={(e) => setCntRuleRate(e.target.value)} />
            </FormField>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setContractOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Draft</Button>
          </div>
        </form>
      </Drawer>

      {/* Add Rate Rule Drawer */}
      <Drawer open={Boolean(ruleContractId)} title="Add Rate Card Rule" onClose={() => setRuleContractId(null)}>
        <form onSubmit={(e) => void handleAddRule(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField id="rr-cat" label="Charge Category">
            <Select
              id="rr-cat"
              value={ruleCategory}
              onChange={(e) => setRuleCategory(e.target.value as ChargeCategory)}
              options={[
                { value: 'storage', label: 'Storage' },
                { value: 'handling', label: 'Handling' },
                { value: 'packaging', label: 'Packaging' },
                { value: 'special', label: 'Special / VAS' },
              ]}
            />
          </FormField>
          <FormField id="rr-act" label="Activity Type" required>
            <Input id="rr-act" required value={ruleActivity} onChange={(e) => setRuleActivity(e.target.value)} placeholder="inbound_unloading" />
          </FormField>
          <FormField id="rr-unit" label="Billing Unit">
            <Select
              id="rr-unit"
              value={ruleUnit}
              onChange={(e) => setRuleUnit(e.target.value as RateBillingUnit)}
              options={[
                { value: 'pallet_day', label: 'Pallet / Day' },
                { value: 'bin_day', label: 'Bin / Day' },
                { value: 'cbm_day', label: 'CBM / Day' },
                { value: 'sqft_month', label: 'Sqft / Month' },
                { value: 'carton', label: 'Carton' },
                { value: 'unit', label: 'Unit' },
                { value: 'order', label: 'Order' },
                { value: 'hour', label: 'Hour' },
              ]}
            />
          </FormField>
          <FormField id="rr-amt" label={`Rate (${client.currency})`} required>
            <Input id="rr-amt" type="number" min={0} step="0.01" required value={ruleRate} onChange={(e) => setRuleRate(e.target.value)} />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setRuleContractId(null)}>Cancel</Button>
            <Button type="submit" variant="primary">Add Rule</Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={Boolean(terminateTarget)}
        title={`Terminate contract ${terminateTarget?.contractNumber ?? ''}?`}
        description="Termination is permanent and logged in the immutable audit trail."
        destructive
        confirmLabel="Terminate"
        onConfirm={() => void handleTerminate()}
        onCancel={() => setTerminateTarget(null)}
      />
    </AppShell>
  );
}
