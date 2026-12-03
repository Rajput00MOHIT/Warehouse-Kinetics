import { useCallback, useEffect, useState } from 'react';
import {
  WH09_MANAGE_ROLES,
  type PickerProductivityRow,
  type PickStrategyRule,
  type PickStrategyType,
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
import { ApiClientError } from '../../services/apiClient.js';
import {
  createPickStrategyRule,
  getPickerProductivity,
  listPickStrategyRules,
} from '../../services/advancedPickingClient.js';

export function AdvancedPickingPanel({ warehouseId }: { warehouseId: string }) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const canManage = user ? user.roles.some((r) => WH09_MANAGE_ROLES.includes(r)) : false;

  const [rules, setRules] = useState<PickStrategyRule[]>([]);
  const [productivity, setProductivity] = useState<PickerProductivityRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [ruleName, setRuleName] = useState('');
  const [strategyType, setStrategyType] = useState<PickStrategyType>('batch');
  const [minLines, setMinLines] = useState('1');
  const [priorityOrder, setPriorityOrder] = useState('10');

  const loadData = useCallback(async () => {
    if (!warehouseId) return;
    setLoading(true);
    setError(null);
    try {
      const [r, p] = await Promise.all([
        listPickStrategyRules(warehouseId),
        getPickerProductivity(warehouseId),
      ]);
      setRules(r);
      setProductivity(p);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load strategy & productivity data.');
    } finally {
      setLoading(false);
    }
  }, [warehouseId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (!warehouseId) {
    return (
      <EmptyState
        title="Select a warehouse"
        description="Choose a warehouse filter above to manage picking strategy rules and view operator telemetry."
      />
    );
  }

  const handleSaveRule = async () => {
    if (!ruleName.trim()) return;
    try {
      await createPickStrategyRule({
        warehouseId,
        ruleName: ruleName.trim(),
        strategyType,
        minLines: Number(minLines) || 1,
        requireMultiZone: strategyType.startsWith('zone'),
        maxOrdersPerBatch: 10,
        priorityOrder: Number(priorityOrder) || 100,
      });
      pushToast({ title: 'Strategy rule saved', tone: 'success' });
      setDrawerOpen(false);
      setRuleName('');
      await loadData();
    } catch (err) {
      pushToast({
        title: 'Save failed',
        description: err instanceof ApiClientError ? err.message : 'Could not save strategy rule.',
        tone: 'danger',
      });
    }
  };

  const ruleCols: ColumnDef<PickStrategyRule>[] = [
    { key: 'priorityOrder', header: 'Priority', render: (r) => r.priorityOrder },
    { key: 'ruleName', header: 'Rule Name', render: (r) => r.ruleName },
    { key: 'strategyType', header: 'Strategy', render: (r) => <StatusBadge>{r.strategyType}</StatusBadge> },
    { key: 'lines', header: 'Min Lines', render: (r) => r.minLines },
    { key: 'multiZone', header: 'Multi-Zone', render: (r) => (r.requireMultiZone ? 'Yes' : 'No') },
  ];

  const prodCols: ColumnDef<PickerProductivityRow>[] = [
    { key: 'operatorName', header: 'Operator', render: (p) => p.operatorName },
    { key: 'tasksCompleted', header: 'Tasks Completed', render: (p) => p.tasksCompleted },
    { key: 'executionsCount', header: 'Pick Scans', render: (p) => p.executionsCount },
    { key: 'totalUnitsPicked', header: 'Units Picked', render: (p) => p.totalUnitsPicked },
    { key: 'exceptionsReported', header: 'Exceptions', render: (p) => p.exceptionsReported },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Picking Strategy Rules</h3>
        {canManage && <Button onClick={() => setDrawerOpen(true)}>New Strategy Rule</Button>}
      </div>

      {loading && <LoadingState message="Loading strategy & telemetry..." />}
      {!loading && error && <ErrorState title="Unable to load" description={error} onAction={() => void loadData()} />}

      {!loading && !error && (
        <>
          {rules.length === 0 ? (
            <EmptyState
              title="No custom strategy rules"
              description="System uses default discrete/batch/cluster/zone heuristics until custom rules are added."
            />
          ) : (
            <DataTable columns={ruleCols} rows={rules} getRowKey={(r) => r.id} />
          )}

          <div>
            <h3 className="mb-2 text-sm font-semibold">Picker Productivity Telemetry</h3>
            {productivity.length === 0 ? (
              <EmptyState title="No pick executions yet" description="Productivity metrics populate as picks are confirmed." />
            ) : (
              <DataTable columns={prodCols} rows={productivity} getRowKey={(p) => p.operatorId} />
            )}
          </div>
        </>
      )}

      <Drawer open={drawerOpen} onClose={() => setDrawerOpen(false)} title="New Picking Strategy Rule">
        <div className="space-y-4">
          <FormField id="psr-name" label="Rule Name">
            <Input id="psr-name" value={ruleName} onChange={(e) => setRuleName(e.target.value)} />
          </FormField>
          <FormField id="psr-type" label="Strategy Type">
            <Select
              id="psr-type"
              value={strategyType}
              onChange={(e) => setStrategyType(e.target.value as PickStrategyType)}
              options={[
                { value: 'discrete', label: 'Discrete' },
                { value: 'batch', label: 'Batch' },
                { value: 'cluster', label: 'Cluster (Cart/Tote)' },
                { value: 'zone_parallel', label: 'Zone Parallel' },
                { value: 'zone_pick_and_pass', label: 'Zone Pick-and-Pass' },
              ]}
            />
          </FormField>
          <FormField id="psr-min" label="Minimum Order Lines">
            <Input id="psr-min" type="number" value={minLines} onChange={(e) => setMinLines(e.target.value)} />
          </FormField>
          <FormField id="psr-pri" label="Priority Order">
            <Input id="psr-pri" type="number" value={priorityOrder} onChange={(e) => setPriorityOrder(e.target.value)} />
          </FormField>
          <Button onClick={() => void handleSaveRule()}>Save Strategy Rule</Button>
        </div>
      </Drawer>
    </div>
  );
}
