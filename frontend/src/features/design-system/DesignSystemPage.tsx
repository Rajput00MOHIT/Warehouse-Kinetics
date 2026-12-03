import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmationDialog,
  DataTable,
  Divider,
  Drawer,
  DropdownMenu,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Pagination,
  Select,
  StatusBadge,
  Switch,
  TableToolbar,
  Tabs,
  Textarea,
  Tooltip,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { AppShell } from '../../layouts/AppShell.js';

interface MockComponentRow {
  id: string;
  componentName: string;
  category: string;
  status: 'implemented' | 'planned';
  notes: string;
}

const MOCK_INVENTORY_ROWS: MockComponentRow[] = [
  {
    id: 'CMP-01',
    componentName: 'Button / IconButton',
    category: 'Primitive',
    status: 'implemented',
    notes: 'Primary, secondary, ghost, danger variants + loading state',
  },
  {
    id: 'CMP-02',
    componentName: 'DataTable / TableToolbar / Pagination',
    category: 'Data Display',
    status: 'implemented',
    notes: 'Sticky headers, search toolbar, compact density, tabular numeric alignment',
  },
  {
    id: 'CMP-03',
    componentName: 'Tooltip / DropdownMenu / ConfirmationDialog / Drawer',
    category: 'Overlay',
    status: 'implemented',
    notes: 'Keyboard-accessible overlays and action menus',
  },
  {
    id: 'CMP-04',
    componentName: 'ToastProvider / useToast',
    category: 'Feedback',
    status: 'implemented',
    notes: 'Accessible live-region notification stack',
  },
  {
    id: 'CMP-05',
    componentName: 'DatePicker / Combobox',
    category: 'Form Control',
    status: 'planned',
    notes: 'Deferred until operational filter requirements are finalized',
  },
];

const COLOR_SWATCHES = [
  { token: '--color-background', hex: '#f8fafc', label: 'Background' },
  { token: '--color-surface', hex: '#ffffff', label: 'Surface' },
  { token: '--color-surface-muted', hex: '#f1f5f9', label: 'Surface Muted' },
  { token: '--color-text-primary', hex: '#0f172a', label: 'Text Primary' },
  { token: '--color-text-secondary', hex: '#475569', label: 'Text Secondary' },
  { token: '--color-primary', hex: '#1B2CC1', label: 'Primary' },
  { token: '--color-success', hex: '#15803d', label: 'Success' },
  { token: '--color-warning', hex: '#b45309', label: 'Warning' },
  { token: '--color-danger', hex: '#b91c1c', label: 'Danger' },
  { token: '--color-info', hex: '#0369a1', label: 'Info' },
];

const SPACING_TOKENS = [
  { token: '--space-1', px: '4px' },
  { token: '--space-2', px: '8px' },
  { token: '--space-3', px: '12px' },
  { token: '--space-4', px: '16px' },
  { token: '--space-6', px: '24px' },
  { token: '--space-8', px: '32px' },
];

export function DesignSystemPage() {
  const [activeTab, setActiveTab] = useState('tokens');
  const [compactTable, setCompactTable] = useState(false);
  const [tableSearch, setTableSearch] = useState('');
  const [checked, setChecked] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [page, setPage] = useState(1);
  const { pushToast } = useToast();

  const filteredRows = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    if (!q) return MOCK_INVENTORY_ROWS;
    return MOCK_INVENTORY_ROWS.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.componentName.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q),
    );
  }, [tableSearch]);

  const columns: ColumnDef<MockComponentRow>[] = [
    {
      key: 'id',
      header: 'ID',
      render: (row) => <code>{row.id}</code>,
    },
    {
      key: 'componentName',
      header: 'Component',
      render: (row) => <strong>{row.componentName}</strong>,
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => row.category,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={row.status === 'implemented' ? 'success' : 'neutral'}>
          {row.status === 'implemented' ? 'Implemented' : 'Planned'}
        </StatusBadge>
      ),
    },
    {
      key: 'notes',
      header: 'Notes',
      render: (row) => row.notes,
    },
  ];

  return (
    <AppShell
      title="Design System Showcase"
      subtitle="Token-driven enterprise UI primitives, states, and layout patterns (mock preview data only)."
      breadcrumbs={[
        { label: 'Platform', href: '/' },
        { label: 'Design System' },
      ]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <Button variant="secondary" size="sm" onClick={() => setDrawerOpen(true)}>
            Open Drawer
          </Button>
          <Button variant="danger" size="sm" onClick={() => setDialogOpen(true)}>
            Test Confirm Dialog
          </Button>
        </div>
      }
    >
      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          { id: 'tokens', label: 'Tokens & Typography' },
          { id: 'controls', label: 'Controls & Overlays' },
          { id: 'table', label: 'Data Table (Mock Data)' },
          { id: 'states', label: 'System States' },
        ]}
      />

      {activeTab === 'tokens' ? (
        <div className="grid-2">
          <Card>
            <CardHeader title="Semantic Color Tokens" description="Restrained enterprise palette." />
            <CardBody>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 'var(--space-3)',
                }}
              >
                {COLOR_SWATCHES.map((swatch) => (
                  <div
                    key={swatch.token}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-2)',
                      fontSize: 'var(--text-xs)',
                    }}
                  >
                    <span
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 'var(--radius-sm)',
                        backgroundColor: `var(${swatch.token})`,
                        border: '1px solid var(--color-border-strong)',
                        flexShrink: 0,
                      }}
                    />
                    <div>
                      <div style={{ fontWeight: 600 }}>{swatch.label}</div>
                      <code style={{ color: 'var(--color-text-muted)' }}>
                        {swatch.token} ({swatch.hex})
                      </code>
                    </div>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Typography & Spacing Scale" description="4px base grid and readable hierarchy." />
            <CardBody>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                <div style={{ fontSize: 'var(--text-2xl)', fontWeight: 600 }}>Heading 2XL (24px)</div>
                <div style={{ fontSize: 'var(--text-xl)', fontWeight: 600 }}>Heading XL (20px)</div>
                <div style={{ fontSize: 'var(--text-md)', fontWeight: 600 }}>Section MD (16px)</div>
                <div style={{ fontSize: 'var(--text-base)' }}>Body Base (14px)</div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  Label XS (12px) · <span style={{ fontFamily: 'var(--font-mono)' }}>12,450.00</span> (Mono Tabular)
                </div>
              </div>
              <Divider className="ops-divider" />
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 'var(--space-2)',
                  marginTop: 'var(--space-3)',
                }}
              >
                {SPACING_TOKENS.map((sp) => (
                  <div
                    key={sp.token}
                    style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', fontSize: 'var(--text-xs)' }}
                  >
                    <code style={{ width: 90 }}>{sp.token}</code>
                    <span
                      style={{
                        height: 10,
                        width: `var(${sp.token})`,
                        backgroundColor: 'var(--color-primary)',
                        borderRadius: 2,
                      }}
                    />
                    <span style={{ color: 'var(--color-text-muted)' }}>{sp.px}</span>
                  </div>
                ))}
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {activeTab === 'controls' ? (
        <div className="grid-2">
          <Card>
            <CardHeader
              title="Buttons, Tooltips, Dropdown & Toasts"
              description="Interactive primitives and overlay triggers."
            />
            <CardBody>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                <Tooltip content="Primary operational action">
                  <Button
                    variant="primary"
                    onClick={() =>
                      pushToast({
                        title: 'Action Recorded',
                        description: 'Sample toast triggered from Design System Showcase.',
                        tone: 'success',
                      })
                    }
                  >
                    Trigger Toast
                  </Button>
                </Tooltip>
                <DropdownMenu
                  trigger={
                    <Button variant="secondary" rightIcon={<ChevronDown size={14} />}>
                      Row Actions
                    </Button>
                  }
                  items={[
                    {
                      id: 'inspect',
                      label: 'Inspect Details',
                      onSelect: () => setDrawerOpen(true),
                    },
                    {
                      id: 'archive',
                      label: 'Archive Item',
                      destructive: true,
                      onSelect: () => setDialogOpen(true),
                    },
                  ]}
                />
                <Button variant="ghost">Ghost</Button>
                <Button variant="primary" loading>
                  Saving
                </Button>
              </div>
              <Divider className="ops-divider" />
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 'var(--space-2)',
                  marginTop: 'var(--space-4)',
                }}
              >
                <StatusBadge tone="neutral">Draft</StatusBadge>
                <StatusBadge tone="info">In Progress</StatusBadge>
                <StatusBadge tone="success">Verified</StatusBadge>
                <StatusBadge tone="warning">Attention</StatusBadge>
                <StatusBadge tone="danger">Blocked</StatusBadge>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Form Controls" description="Labels, helper text, and error states." />
            <CardBody>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <FormField
                  id="demo-input"
                  label="Configuration Key"
                  required
                  helperText="Use uppercase snake_case identifiers."
                >
                  <Input id="demo-input" defaultValue="DEFAULT_WAREHOUSE_TZ" />
                </FormField>

                <FormField id="demo-select" label="Density Mode">
                  <Select
                    id="demo-select"
                    options={[
                      { value: 'default', label: 'Default (Comfortable)' },
                      { value: 'compact', label: 'Compact (High Density)' },
                    ]}
                  />
                </FormField>

                <FormField id="demo-textarea" label="Notes" error="Example validation error state.">
                  <Textarea id="demo-textarea" hasError defaultValue="Invalid value" />
                </FormField>

                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
                  <Checkbox
                    label="Require confirmation"
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                  />
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <Switch
                      label="Compact table density"
                      checked={compactTable}
                      onCheckedChange={setCompactTable}
                    />
                    <span style={{ fontSize: 'var(--text-xs)' }}>Compact mode</span>
                  </div>
                </div>
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {activeTab === 'table' ? (
        <Card>
          <CardHeader
            title="Component Inventory Preview (Mock Data)"
            description="Demonstrates TableToolbar, sticky header, density toggle, and pagination."
          />
          <CardBody>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <TableToolbar
                searchValue={tableSearch}
                onSearchChange={setTableSearch}
                searchPlaceholder="Filter components..."
                actions={
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <Switch
                      label="Toggle compact table"
                      checked={compactTable}
                      onCheckedChange={setCompactTable}
                    />
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                      Compact density
                    </span>
                  </div>
                }
              />
              <DataTable
                columns={columns}
                rows={filteredRows}
                getRowKey={(row) => row.id}
                density={compactTable ? 'compact' : 'default'}
              />
              <Pagination
                page={page}
                totalPages={1}
                totalItems={filteredRows.length}
                onPageChange={setPage}
              />
            </div>
          </CardBody>
        </Card>
      ) : null}

      {activeTab === 'states' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <Alert tone="warning" title="Sample Warning Alert">
            Alerts communicate operational or system conditions without visual clutter.
          </Alert>
          <div className="grid-2">
            <EmptyState
              title="Empty State Pattern"
              description="Used when a filtered list or queue has no matching records."
              actionLabel="Reset Filters"
              onAction={() => undefined}
            />
            <ErrorState
              title="Error Recovery Pattern"
              description="Explains what failed and provides a clear retry action."
              actionLabel="Retry Request"
              onAction={() => undefined}
            />
          </div>
          <LoadingState message="Loading operational records..." />
        </div>
      ) : null}

      <ConfirmationDialog
        open={dialogOpen}
        title="Confirm Destructive Action"
        description="This demonstrates the standard confirmation dialog for irreversible operational actions."
        destructive
        confirmLabel="Proceed"
        onConfirm={() => setDialogOpen(false)}
        onCancel={() => setDialogOpen(false)}
      />

      <Drawer open={drawerOpen} title="Detail Drawer Pattern" onClose={() => setDrawerOpen(false)}>
        <p style={{ marginTop: 0, color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
          Slide-over drawers allow operators to inspect or edit records without losing their place
          in a data table.
        </p>
      </Drawer>
    </AppShell>
  );
}
