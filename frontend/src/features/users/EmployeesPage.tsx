import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  INTERNAL_ROLES,
  USER_MANAGE_ROLES,
  type EmployeeRecord,
  type InternalRole,
  type Warehouse,
} from '@ops/contracts';
import {
  Alert,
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
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { Plus, RefreshCw, UserCheck, UserX, KeyRound, Mail } from 'lucide-react';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { listWarehouses } from '../../services/wh01Client.js';
import {
  activateEmployee,
  createEmployee,
  deactivateEmployee,
  getEmployeeDetail,
  issueEmployeeTempPassword,
  listEmployees,
  resendEmployeeInvite,
  updateEmployee,
  type EmployeeActivityItem,
} from '../../services/usersClient.js';

const MANAGER_ALLOWED_ROLES = new Set<string>([
  'operations_supervisor',
  'inventory_controller',
  'receiving_operator',
  'picking_operator',
  'viewer',
]);

export function EmployeesPage() {
  const { user, hasAnyRole } = useAuth();
  const { pushToast } = useToast();
  const canManage = hasAnyRole(USER_MANAGE_ROLES);
  const isAdmin = Boolean(user?.roles.includes('warehouse_admin'));

  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

const ROLE_RESPONSIBILITIES: Record<InternalRole, string> = {
  warehouse_admin: 'Full platform governance, warehouse setup, employee onboarding, RBAC, and all operational modules.',
  warehouse_owner: 'Executive visibility, billing run & contract approvals, and multi-warehouse financial oversight.',
  finance_manager: 'Client contracts, rate rules, storage snapshots, billing runs, adjustments, and financial reports.',
  warehouse_manager: 'Inbound & outbound planning, wave release, client allocations, location setup, and operator onboarding.',
  operations_supervisor: 'Floor supervision, GRN completion, non-self cycle count & RMA approvals, and exception resolution.',
  inventory_controller: 'Product/SKU catalog, inventory balances, adjustments, cycle counts, and RMA quality inspection.',
  receiving_operator: 'Inbound check-in/receiving, Scan Web GRN line counting, and putaway execution.',
  picking_operator: 'Pick task execution, packing & LPN sealing, package labels, and dispatch loading/verification.',
  viewer: 'Read-only access to operational dashboards, inventory, and reports within assigned warehouses.',
};

  // Create Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [newEmployeeId, setNewEmployeeId] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newDepartment, setNewDepartment] = useState('');
  const [newRole, setNewRole] = useState<InternalRole>('picking_operator');
  const [newGlobalAccess, setNewGlobalAccess] = useState(false);
  const [newWarehouseIds, setNewWarehouseIds] = useState<string[]>([]);
  const [newOnboardingMode, setNewOnboardingMode] = useState<'invite' | 'temporary_password'>('invite');
  const [submitting, setSubmitting] = useState(false);

  // Issued credential banner (one-time display)
  const [issuedCredential, setIssuedCredential] = useState<{
    email: string;
    label: string;
    value: string;
    expiresAt: string;
    isInvite?: boolean;
  } | null>(null);

  // Detail & Edit Drawer
  const [selectedEmployee, setSelectedEmployee] = useState<EmployeeRecord | null>(null);
  const [activity, setActivity] = useState<EmployeeActivityItem[]>([]);
  const [editEmployeeId, setEditEmployeeId] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editDepartment, setEditDepartment] = useState('');
  const [editRole, setEditRole] = useState<InternalRole>('picking_operator');
  const [editGlobalAccess, setEditGlobalAccess] = useState(false);
  const [editWarehouseIds, setEditWarehouseIds] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [empRes, whRes] = await Promise.all([
        listEmployees({
          page: 1,
          pageSize: 50,
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(roleFilter ? { role: roleFilter } : {}),
          ...(statusFilter !== '' ? { isActive: statusFilter === 'active' } : {}),
        }),
        listWarehouses({ page: 1, pageSize: 100 }),
      ]);
      setEmployees(empRes.items);
      setWarehouses(whRes.items);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load employees.');
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const assignableRoles = INTERNAL_ROLES.filter((r) =>
    isAdmin ? true : MANAGER_ALLOWED_ROLES.has(r),
  ) as InternalRole[];

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await createEmployee({
        email: newEmail.trim(),
        fullName: newFullName.trim(),
        employeeId: newEmployeeId.trim() || null,
        department: newDepartment.trim() || null,
        roles: [newRole],
        hasGlobalWarehouseAccess: newGlobalAccess,
        warehouseIds: newGlobalAccess ? [] : newWarehouseIds,
        onboardingMode: newOnboardingMode,
        isActive: true,
      });

      if (res.issuedInviteToken) {
        setIssuedCredential({
          email: res.employee.email,
          label: 'One-Time Invitation Token',
          value: res.issuedInviteToken,
          expiresAt: res.inviteExpiresAt ?? '',
          isInvite: true,
        });
      } else if (res.issuedTemporaryPassword) {
        setIssuedCredential({
          email: res.employee.email,
          label: 'One-Time Temporary Password',
          value: res.issuedTemporaryPassword,
          expiresAt: res.tempPasswordExpiresAt ?? '',
          isInvite: false,
        });
      }

      pushToast({
        tone: 'success',
        title: 'Employee Created',
        description: `${res.employee.fullName} (${res.employee.email}) created.`,
      });
      setCreateOpen(false);
      setNewEmployeeId('');
      setNewEmail('');
      setNewFullName('');
      setNewDepartment('');
      setNewWarehouseIds([]);
      setNewGlobalAccess(false);
      await loadData();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Create Failed',
        description: err instanceof Error ? err.message : 'Unable to create employee.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function openEmployeeDetail(emp: EmployeeRecord) {
    setSelectedEmployee(emp);
    setEditEmployeeId(emp.employeeId ?? '');
    setEditFullName(emp.fullName);
    setEditDepartment(emp.department ?? '');
    setEditRole((emp.roles[0] as InternalRole) ?? 'viewer');
    setEditGlobalAccess(emp.hasGlobalWarehouseAccess);
    setEditWarehouseIds(emp.warehouseIds);
    try {
      const detail = await getEmployeeDetail(emp.id);
      setSelectedEmployee(detail.employee);
      setActivity(detail.activity);
    } catch {
      setActivity([]);
    }
  }

  async function handleUpdateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedEmployee) return;
    try {
      setSubmitting(true);
      const updated = await updateEmployee(selectedEmployee.id, {
        fullName: editFullName.trim(),
        employeeId: editEmployeeId.trim() || null,
        department: editDepartment.trim() || null,
        roles: [editRole],
        hasGlobalWarehouseAccess: editGlobalAccess,
        warehouseIds: editGlobalAccess ? [] : editWarehouseIds,
      });
      setSelectedEmployee(updated);
      pushToast({ tone: 'success', title: 'Employee Updated', description: `${updated.fullName} saved.` });
      await loadData();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Update Failed',
        description: err instanceof Error ? err.message : 'Unable to update employee.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(emp: EmployeeRecord) {
    try {
      const updated = emp.isActive
        ? await deactivateEmployee(emp.id, 'Admin deactivation')
        : await activateEmployee(emp.id, 'Admin activation');
      pushToast({
        tone: 'success',
        title: updated.isActive ? 'Employee Activated' : 'Employee Deactivated',
        description: updated.email,
      });
      if (selectedEmployee?.id === emp.id) setSelectedEmployee(updated);
      await loadData();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Action Failed',
        description: err instanceof Error ? err.message : 'Status update failed.',
      });
    }
  }

  async function handleResendInvite(emp: EmployeeRecord) {
    try {
      const res = await resendEmployeeInvite(emp.id);
      setIssuedCredential({
        email: res.email,
        label: 'One-Time Invitation Token',
        value: res.issuedInviteToken,
        expiresAt: res.expiresAt,
      });
      pushToast({ tone: 'success', title: 'Invitation Issued', description: `New invite token created for ${res.email}` });
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Invite Failed',
        description: err instanceof Error ? err.message : 'Failed to issue invite.',
      });
    }
  }

  async function handleIssueTempPassword(emp: EmployeeRecord) {
    try {
      const res = await issueEmployeeTempPassword(emp.id);
      setIssuedCredential({
        email: res.email,
        label: 'One-Time Temporary Password',
        value: res.issuedTemporaryPassword,
        expiresAt: res.tempPasswordExpiresAt,
      });
      pushToast({ tone: 'success', title: 'Temporary Password Issued', description: `Must change on next login for ${res.email}` });
      await loadData();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Failed',
        description: err instanceof Error ? err.message : 'Failed to issue temporary password.',
      });
    }
  }

  const columns: ColumnDef<EmployeeRecord>[] = [
    {
      key: 'fullName',
      header: 'Employee',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600 }}>{row.fullName}</div>
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>{row.email}</div>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Roles',
      render: (row) => (
        <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
          {row.roles.map((r) => (
            <StatusBadge key={r} tone="info">{r}</StatusBadge>
          ))}
        </div>
      ),
    },
    {
      key: 'employeeId',
      header: 'Employee ID',
      render: (row) => row.employeeId || '—',
    },
    {
      key: 'department',
      header: 'Department',
      render: (row) => row.department || '—',
    },
    {
      key: 'scope',
      header: 'Warehouse Scope',
      render: (row) =>
        row.hasGlobalWarehouseAccess ? (
          <StatusBadge tone="success">Global Access</StatusBadge>
        ) : (
          <span>{row.warehouseIds.length} warehouse(s)</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <div style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
          <StatusBadge tone={row.isActive ? 'success' : 'neutral'}>{row.isActive ? 'Active' : 'Inactive'}</StatusBadge>
          {row.mustChangePassword && <StatusBadge tone="warning">Pwd Reset Req</StatusBadge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div style={{ display: 'flex', gap: '0.35rem' }}>
          <Button size="sm" variant="secondary" onClick={() => void openEmployeeDetail(row)}>
            Manage
          </Button>
          {canManage && row.id !== user?.id && (
            <Button
              size="sm"
              variant={row.isActive ? 'danger' : 'primary'}
              onClick={() => void handleToggleActive(row)}
            >
              {row.isActive ? 'Deactivate' : 'Activate'}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <AppShell
      title="Employee & Access Management"
      subtitle="Manage internal warehouse employees, canonical roles, warehouse scopes, invitations, and account status."
      workspaceContext="Master Data & Setup"
      breadcrumbs={[{ label: 'Employees' }]}
      headerActions={
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <Button variant="secondary" leftIcon={<RefreshCw size={16} />} onClick={() => void loadData()}>
            Refresh
          </Button>
          {canManage && (
            <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setCreateOpen(true)}>
              Create Employee
            </Button>
          )}
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {error && <Alert tone="danger" title="Error">{error}</Alert>}

        {issuedCredential && (
          <Alert tone="warning" title={`${issuedCredential.label} for ${issuedCredential.email}`}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <span>Copy this credential now — it will not be shown again:</span>
              <code style={{ fontWeight: 700, fontSize: 'var(--text-sm)', wordBreak: 'break-all' }}>{issuedCredential.value}</code>
              {issuedCredential.isInvite && (
                <span style={{ fontSize: 'var(--text-xs)' }}>
                  Share the invite link below with the employee so they can set their own password on <code>/accept-invite</code>.
                </span>
              )}
              {issuedCredential.expiresAt && (
                <span style={{ fontSize: 'var(--text-xs)' }}>Expires: {new Date(issuedCredential.expiresAt).toLocaleString()}</span>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const text = issuedCredential.isInvite
                      ? `${window.location.origin}/accept-invite?token=${encodeURIComponent(issuedCredential.value)}`
                      : issuedCredential.value;
                    void navigator.clipboard?.writeText(text);
                    pushToast({
                      tone: 'success',
                      title: issuedCredential.isInvite ? 'Invite Link Copied' : 'Password Copied',
                      description: issuedCredential.isInvite ? 'Direct /accept-invite link copied to clipboard.' : 'Temporary password copied.',
                    });
                  }}
                >
                  {issuedCredential.isInvite ? 'Copy Invite Link' : 'Copy Temp Password'}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setIssuedCredential(null)}>
                  Dismiss
                </Button>
              </div>
            </div>
          </Alert>
        )}

        <Card>
          <CardHeader title="Filters" />
          <CardBody>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
              <FormField id="emp-search" label="Search">
                <Input
                  id="emp-search"
                  placeholder="Name, email, employee ID, or department..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </FormField>
              <FormField id="emp-role-filter" label="Role">
                <Select
                  id="emp-role-filter"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Roles' },
                    ...INTERNAL_ROLES.map((r) => ({ value: r, label: r })),
                  ]}
                />
              </FormField>
              <FormField id="emp-status-filter" label="Account Status">
                <Select
                  id="emp-status-filter"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  options={[
                    { value: '', label: 'All Statuses' },
                    { value: 'active', label: 'Active' },
                    { value: 'inactive', label: 'Inactive' },
                  ]}
                />
              </FormField>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={`Internal Employees (${employees.length})`} />
          <CardBody>
            <DataTable
              columns={columns}
              rows={employees}
              getRowKey={(row) => row.id}
              loading={loading}
              emptyTitle="No internal employees match the current filters."
            />
          </CardBody>
        </Card>
      </div>

      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="Onboard Employee">
        <form onSubmit={(e) => void handleCreateSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div className="grid-2">
            <FormField id="emp-new-id" label="Employee ID" helperText="e.g. EMP-101">
              <Input id="emp-new-id" value={newEmployeeId} onChange={(e) => setNewEmployeeId(e.target.value.toUpperCase())} placeholder="EMP-101" />
            </FormField>
            <FormField id="emp-new-dept" label="Department (Optional)">
              <Input id="emp-new-dept" value={newDepartment} onChange={(e) => setNewDepartment(e.target.value)} placeholder="e.g. Inbound, Outbound" />
            </FormField>
          </div>
          <FormField id="emp-new-email" label="Email" required>
            <Input id="emp-new-email" type="email" autoComplete="off" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
          </FormField>
          <FormField id="emp-new-name" label="Full Name" required>
            <Input id="emp-new-name" autoComplete="off" value={newFullName} onChange={(e) => setNewFullName(e.target.value)} required />
          </FormField>
          <FormField id="emp-new-role" label="Role & Responsibilities" required>
            <Select
              id="emp-new-role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as InternalRole)}
              options={assignableRoles.map((r) => ({ value: r, label: r }))}
            />
          </FormField>
          <Alert tone="info" title={`Responsibilities: ${newRole}`}>
            {ROLE_RESPONSIBILITIES[newRole]}
          </Alert>
          <FormField id="emp-new-mode" label="Onboarding Method" required>
            <Select
              id="emp-new-mode"
              value={newOnboardingMode}
              onChange={(e) => setNewOnboardingMode(e.target.value as 'invite' | 'temporary_password')}
              options={[
                { value: 'invite', label: 'Send Invitation Token (/accept-invite)' },
                { value: 'temporary_password', label: 'Issue Temporary Password (Force change on first login)' },
              ]}
            />
          </FormField>
          {isAdmin && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--text-sm)' }}>
              <input
                type="checkbox"
                checked={newGlobalAccess}
                onChange={(e) => setNewGlobalAccess(e.target.checked)}
              />
              Grant Global Warehouse Access
            </label>
          )}
          {!newGlobalAccess && (
            <FormField id="emp-new-wh" label="Assigned Warehouses" required={warehouses.length > 0}>
              {warehouses.length === 0 ? (
                <Alert tone="info">
                  No warehouses exist yet. You can create this employee now and assign warehouses
                  later, enable <strong>Grant Global Warehouse Access</strong> above, or{' '}
                  <Link to="/warehouses" className="text-blue-600 hover:underline font-medium">
                    create a warehouse first
                  </Link>
                  .
                </Alert>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: 160, overflowY: 'auto' }}>
                  {warehouses.map((w) => (
                    <label key={w.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--text-sm)' }}>
                      <input
                        type="checkbox"
                        checked={newWarehouseIds.includes(w.id)}
                        onChange={(e) =>
                          setNewWarehouseIds((prev) =>
                            e.target.checked ? [...prev, w.id] : prev.filter((id) => id !== w.id),
                          )
                        }
                      />
                      {w.code} — {w.name}
                    </label>
                  ))}
                </div>
              )}
            </FormField>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.5rem' }}>
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={submitting}>Create Employee</Button>
          </div>
        </form>
      </Drawer>

      <Drawer
        open={Boolean(selectedEmployee)}
        onClose={() => setSelectedEmployee(null)}
        title={selectedEmployee ? `Manage ${selectedEmployee.fullName}` : 'Employee Details'}
      >
        {selectedEmployee && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <StatusBadge tone={selectedEmployee.isActive ? 'success' : 'neutral'}>
                {selectedEmployee.isActive ? 'Active' : 'Inactive'}
              </StatusBadge>
              <StatusBadge tone="info">
                {selectedEmployee.roles.join(', ')}
              </StatusBadge>
            </div>

            {canManage && (
              <>
                <form onSubmit={(e) => void handleUpdateSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  <FormField id="emp-edit-id" label="Employee ID">
                    <Input id="emp-edit-id" value={editEmployeeId} onChange={(e) => setEditEmployeeId(e.target.value)} placeholder="EMP-1042" />
                  </FormField>
                  <FormField id="emp-edit-name" label="Full Name" required>
                    <Input id="emp-edit-name" value={editFullName} onChange={(e) => setEditFullName(e.target.value)} required />
                  </FormField>
                  <FormField id="emp-edit-dept" label="Department">
                    <Input id="emp-edit-dept" value={editDepartment} onChange={(e) => setEditDepartment(e.target.value)} />
                  </FormField>
                  <FormField id="emp-edit-role" label="Role" required>
                    <Select
                      id="emp-edit-role"
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as InternalRole)}
                      options={assignableRoles.map((r) => ({ value: r, label: r }))}
                    />
                  </FormField>
                  {isAdmin && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--text-sm)' }}>
                      <input
                        type="checkbox"
                        checked={editGlobalAccess}
                        onChange={(e) => setEditGlobalAccess(e.target.checked)}
                      />
                      Global Warehouse Access
                    </label>
                  )}
                  {!editGlobalAccess && (
                    <FormField id="emp-edit-wh" label="Warehouse Access">
                      {warehouses.length === 0 ? (
                        <Alert tone="info">
                          No warehouses exist yet.{' '}
                          <Link to="/warehouses" className="text-blue-600 hover:underline font-medium">
                            Create a warehouse
                          </Link>{' '}
                          to assign warehouse-level scope.
                        </Alert>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: 140, overflowY: 'auto' }}>
                          {warehouses.map((w) => (
                            <label key={w.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: 'var(--text-sm)' }}>
                              <input
                                type="checkbox"
                                checked={editWarehouseIds.includes(w.id)}
                                onChange={(e) =>
                                  setEditWarehouseIds((prev) =>
                                    e.target.checked ? [...prev, w.id] : prev.filter((id) => id !== w.id),
                                  )
                                }
                              />
                              {w.code} — {w.name}
                            </label>
                          ))}
                        </div>
                      )}
                    </FormField>
                  )}
                  <Button type="submit" variant="primary" loading={submitting}>Save Profile & Access</Button>
                </form>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem' }}>
                  <Button size="sm" variant="secondary" leftIcon={<Mail size={14} />} onClick={() => void handleResendInvite(selectedEmployee)}>
                    Resend Invite
                  </Button>
                  <Button size="sm" variant="secondary" leftIcon={<KeyRound size={14} />} onClick={() => void handleIssueTempPassword(selectedEmployee)}>
                    Issue Temp Password
                  </Button>
                  {selectedEmployee.id !== user?.id && (
                    <Button
                      size="sm"
                      variant={selectedEmployee.isActive ? 'danger' : 'primary'}
                      leftIcon={selectedEmployee.isActive ? <UserX size={14} /> : <UserCheck size={14} />}
                      onClick={() => void handleToggleActive(selectedEmployee)}
                    >
                      {selectedEmployee.isActive ? 'Deactivate' : 'Activate'}
                    </Button>
                  )}
                </div>
              </>
            )}

            <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem' }}>
              <h4 style={{ margin: '0 0 0.5rem 0', fontSize: 'var(--text-sm)' }}>Recent Account Activity</h4>
              {activity.length === 0 ? (
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>No recent audit activity.</p>
              ) : (
                <ul style={{ margin: 0, paddingLeft: '1rem', fontSize: 'var(--text-xs)', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                  {activity.map((a) => (
                    <li key={a.id}>
                      <strong>{a.action}</strong> ({a.entityType}) — {new Date(a.createdAt).toLocaleString()}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Drawer>
    </AppShell>
  );
}
