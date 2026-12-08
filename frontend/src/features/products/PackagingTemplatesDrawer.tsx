import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  WH03_GLOBAL_TEMPLATE_WRITE_ROLES,
  type ApplyPackagingTemplateResult,
  type Client,
  type PackagingTemplate,
  type PackagingTemplateScope,
  type PackagingTemplateUomCode,
  type Product,
} from '@ops/contracts';
import { Alert, Button, Drawer, FormField, Input, Select, StatusBadge, useToast } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import {
  applyPackagingTemplate,
  createPackagingTemplate,
  deletePackagingTemplate,
  listPackagingTemplates,
} from '../../services/wh03Client.js';

interface PackagingTemplatesDrawerProps {
  open: boolean;
  clients: Client[];
  products: Product[];
  onClose: () => void;
  onApplied: () => void;
}

export function PackagingTemplatesDrawer({
  open,
  clients,
  products,
  onClose,
  onApplied,
}: PackagingTemplatesDrawerProps) {
  const { pushToast } = useToast();
  const { hasAnyRole } = useAuth();
  const canCreateGlobal = hasAnyRole(WH03_GLOBAL_TEMPLATE_WRITE_ROLES);

  const [templates, setTemplates] = useState<PackagingTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [overrideMultipliers, setOverrideMultipliers] = useState<Record<string, string>>({});
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [previewResult, setPreviewResult] = useState<ApplyPackagingTemplateResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create template form
  const [scope, setScope] = useState<PackagingTemplateScope>('client');
  const [clientId, setClientId] = useState('');
  const [name, setName] = useState('');
  const [uomCode, setUomCode] = useState<PackagingTemplateUomCode>('carton');
  const [multiplier, setMultiplier] = useState('20');
  const [weightKg, setWeightKg] = useState('');

  const loadTemplates = useCallback(async () => {
    if (!open) return;
    try {
      const res = await listPackagingTemplates({ page: 1, pageSize: 50, isActive: true });
      setTemplates(res.items);
      if (res.items[0] && !selectedTemplateId) {
        setSelectedTemplateId(res.items[0].id);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load packaging templates.');
    }
  }, [open, selectedTemplateId]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const handleCreateTemplate = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const created = await createPackagingTemplate({
        scope,
        ...(scope === 'client' ? { clientId } : { clientId: null }),
        name: name.trim(),
        uomCode,
        baseQuantityMultiplier: Number(multiplier),
        ...(weightKg ? { weightKg: Number(weightKg) } : {}),
      });
      pushToast({ tone: 'success', title: 'Template created', description: created.name });
      setName('');
      setWeightKg('');
      setSelectedTemplateId(created.id);
      await loadTemplates();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to create template.');
    } finally {
      setBusy(false);
    }
  };

  const runApply = async (dryRun: boolean) => {
    if (!selectedTemplateId || selectedProductIds.length === 0) {
      setErr('Select a template and at least one product.');
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const items = selectedProductIds.map((pid) => {
        const rawOv = overrideMultipliers[pid]?.trim();
        return {
          productId: pid,
          ...(rawOv ? { baseQuantityMultiplier: Number(rawOv) } : {}),
          confirmOverwrite,
        };
      });
      const res = await applyPackagingTemplate(selectedTemplateId, { items, dryRun });
      setPreviewResult(res);
      if (!dryRun) {
        pushToast({
          tone: 'success',
          title: 'Packaging template applied',
          description: `Created ${res.createdCount}, updated ${res.updatedCount} UOM(s).`,
        });
        onApplied();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to apply template.');
    } finally {
      setBusy(false);
    }
  };

  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId);

  return (
    <Drawer open={open} title="Packaging UOM Templates" onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {err ? <Alert tone="danger" title="Template Error">{err}</Alert> : null}

        <form onSubmit={(e) => void handleCreateTemplate(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', padding: 'var(--space-2)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>New Packaging Template</div>
          <div className="grid-2">
            <FormField id="pt-scope" label="Scope">
              <Select
                id="pt-scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as PackagingTemplateScope)}
                options={[
                  { value: 'client', label: 'Client-Specific' },
                  ...(canCreateGlobal ? [{ value: 'global', label: 'Global (All Clients)' }] : []),
                ]}
              />
            </FormField>
            {scope === 'client' ? (
              <FormField id="pt-client" label="Client" required>
                <Select
                  id="pt-client"
                  required
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  options={[
                    { value: '', label: 'Select client...' },
                    ...clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
                  ]}
                />
              </FormField>
            ) : <div />}
          </div>
          <div className="grid-2">
            <FormField id="pt-name" label="Template Name" required>
              <Input id="pt-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Electronics Carton" />
            </FormField>
            <FormField id="pt-uom" label="Packaging Level" required>
              <Select
                id="pt-uom"
                value={uomCode}
                onChange={(e) => setUomCode(e.target.value as PackagingTemplateUomCode)}
                options={[
                  { value: 'inner_pack', label: 'Inner Pack' },
                  { value: 'carton', label: 'Carton' },
                  { value: 'pallet', label: 'Pallet' },
                ]}
              />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField id="pt-mult" label="Qty per Package" required>
              <Input id="pt-mult" type="number" min={1} step="any" required value={multiplier} onChange={(e) => setMultiplier(e.target.value)} />
            </FormField>
            <FormField id="pt-wt" label="Default Weight (kg)">
              <Input id="pt-wt" type="number" min={0.01} step="any" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} />
            </FormField>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="submit" size="sm" variant="secondary" loading={busy}>
              Save Template
            </Button>
          </div>
        </form>

        <FormField id="pt-select" label="Apply Existing Template">
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <Select
              id="pt-select"
              value={selectedTemplateId}
              onChange={(e) => {
                setSelectedTemplateId(e.target.value);
                setPreviewResult(null);
              }}
              options={[
                { value: '', label: 'Select template...' },
                ...templates.map((t) => ({
                  value: t.id,
                  label: `${t.name} (${t.uomCode} × ${t.baseQuantityMultiplier}) — ${t.scope === 'global' ? 'Global' : t.clientCode}`,
                })),
              ]}
            />
            {selectedTemplate ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void deletePackagingTemplate(selectedTemplate.id).then(() => {
                    setSelectedTemplateId('');
                    void loadTemplates();
                  });
                }}
              >
                Delete
              </Button>
            ) : null}
          </div>
        </FormField>

        <div style={{ maxHeight: '180px', overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', padding: 'var(--space-2)' }}>
          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, marginBottom: '4px' }}>
            Select Target Products ({selectedProductIds.length} selected)
          </div>
          {products.map((p) => {
            const checked = selectedProductIds.includes(p.id);
            return (
              <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '4px 0', borderTop: '1px solid var(--color-border-subtle, #f1f5f9)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--text-xs)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setSelectedProductIds((prev) =>
                        val ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                      );
                      setPreviewResult(null);
                    }}
                  />
                  <span><strong>{p.skuCode}</strong> — {p.name}</span>
                </label>
                {checked ? (
                  <Input
                    aria-label={`Override qty for ${p.skuCode}`}
                    type="number"
                    min={1}
                    step="any"
                    placeholder={`Default (${selectedTemplate?.baseQuantityMultiplier ?? ''})`}
                    value={overrideMultipliers[p.id] ?? ''}
                    onChange={(e) => {
                      setOverrideMultipliers((prev) => ({ ...prev, [p.id]: e.target.value }));
                      setPreviewResult(null);
                    }}
                    style={{ width: '110px' }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>

        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: 'var(--text-xs)' }}>
          <input
            type="checkbox"
            checked={confirmOverwrite}
            onChange={(e) => {
              setConfirmOverwrite(e.target.checked);
              setPreviewResult(null);
            }}
          />
          <span>Confirm overwriting existing UOM values on selected products</span>
        </label>

        {previewResult ? (
          <Alert tone={previewResult.conflictCount > 0 ? 'warning' : 'info'} title={previewResult.dryRun ? 'Template Preview' : 'Template Applied'}>
            <div style={{ fontSize: 'var(--text-xs)' }}>
              Create: <strong>{previewResult.createdCount}</strong> · Update: <strong>{previewResult.updatedCount}</strong> · Conflicts: <strong>{previewResult.conflictCount}</strong>
              <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                {previewResult.items.map((it) => (
                  <li key={it.productId}>
                    <strong>{it.skuCode}</strong>: <StatusBadge tone={it.action === 'conflict' ? 'danger' : 'info'}>{it.action}</StatusBadge>{' '}
                    {it.uomCode} × {it.effectiveMultiplier} {it.hasOverride ? '(override)' : '(inherited)'}
                    {it.message ? ` — ${it.message}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          </Alert>
        ) : null}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button variant="secondary" disabled={!selectedTemplateId || selectedProductIds.length === 0 || busy} onClick={() => void runApply(true)}>
            Preview Apply
          </Button>
          <Button variant="primary" disabled={!previewResult || !previewResult.dryRun || previewResult.conflictCount > 0 || busy} onClick={() => void runApply(false)}>
            Confirm &amp; Apply
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
