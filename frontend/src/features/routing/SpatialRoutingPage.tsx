import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  WH01_WRITE_ROLES,
  type FacingDirection,
  type LocationSpatialInfo,
  type PathwayEdge,
  type PathwayNode,
  type PathwayNodeType,
  type RouteResult,
  type Warehouse,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Checkbox,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  Tabs,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listWarehouses } from '../../services/wh01Client.js';
import {
  calculatePickRoute,
  createPathwayEdge,
  createPathwayNode,
  getWarehouseSpatialLayout,
  updateLocationSpatial,
  updatePathwayEdge,
  type WarehouseSpatialLayout,
} from '../../services/routingClient.js';

export function SpatialRoutingPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const canEdit = WH01_WRITE_ROLES.some((r) => (user?.roles ?? []).includes(r));

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [layout, setLayout] = useState<WarehouseSpatialLayout | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'graph' | 'locations' | 'simulator'>('graph');

  // Add Node Drawer
  const [nodeOpen, setNodeOpen] = useState(false);
  const [nodeCode, setNodeCode] = useState('');
  const [nodeType, setNodeType] = useState<PathwayNodeType>('waypoint');
  const [nodeX, setNodeX] = useState('0');
  const [nodeY, setNodeY] = useState('0');
  const [nodeStart, setNodeStart] = useState(false);

  // Add Edge Drawer
  const [edgeOpen, setEdgeOpen] = useState(false);
  const [fromNodeId, setFromNodeId] = useState('');
  const [toNodeId, setToNodeId] = useState('');
  const [edgeDist, setEdgeDist] = useState('');
  const [edgeBidir, setEdgeBidir] = useState(true);

  // Edit Location Spatial Drawer
  const [editingLoc, setEditingLoc] = useState<LocationSpatialInfo | null>(null);
  const [locAisle, setLocAisle] = useState('');
  const [locX, setLocX] = useState('');
  const [locY, setLocY] = useState('');
  const [locZ, setLocZ] = useState('');
  const [locFacing, setLocFacing] = useState('');
  const [locNodeId, setLocNodeId] = useState('');

  // Route Simulator
  const [simStartNodeId, setSimStartNodeId] = useState('');
  const [simLocIds, setSimLocIds] = useState<Record<string, boolean>>({});
  const [simResult, setSimResult] = useState<RouteResult | null>(null);
  const [simRunning, setSimRunning] = useState(false);

  const loadWarehouses = useCallback(async () => {
    try {
      const res = await listWarehouses({ page: 1, pageSize: 100 });
      setWarehouses(res.items);
      if (res.items[0] && !warehouseId) {
        setWarehouseId(res.items[0].id);
      }
    } catch {
      setWarehouses([]);
    }
  }, [warehouseId]);

  const loadLayout = useCallback(async () => {
    if (!warehouseId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getWarehouseSpatialLayout(warehouseId);
      setLayout(data);
      const start = data.nodes.find((n) => n.isStartPoint);
      if (start && !simStartNodeId) setSimStartNodeId(start.id);
      if (data.nodes.length >= 2 && !fromNodeId) {
        setFromNodeId(data.nodes[0]!.id);
        setToNodeId(data.nodes[1]!.id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load spatial layout');
    } finally {
      setLoading(false);
    }
  }, [warehouseId, simStartNodeId, fromNodeId]);

  useEffect(() => {
    void loadWarehouses();
  }, [loadWarehouses]);

  useEffect(() => {
    void loadLayout();
  }, [loadLayout]);

  const handleCreateNode = async (e: FormEvent) => {
    e.preventDefault();
    if (!warehouseId) return;
    try {
      await createPathwayNode({
        warehouseId,
        nodeCode,
        nodeType,
        coordX: Number(nodeX) || 0,
        coordY: Number(nodeY) || 0,
        isStartPoint: nodeStart,
      });
      pushToast({ tone: 'success', title: `Node ${nodeCode} created` });
      setNodeOpen(false);
      setNodeCode('');
      await loadLayout();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Failed to create node',
      });
    }
  };

  const handleCreateEdge = async (e: FormEvent) => {
    e.preventDefault();
    if (!warehouseId) return;
    try {
      const dist = Number(edgeDist);
      await createPathwayEdge({
        warehouseId,
        fromNodeId,
        toNodeId,
        ...(Number.isFinite(dist) && dist > 0 ? { distanceM: dist } : {}),
        isBidirectional: edgeBidir,
        penaltyFactor: 1,
      });
      pushToast({ tone: 'success', title: 'Pathway edge added' });
      setEdgeOpen(false);
      setEdgeDist('');
      await loadLayout();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Failed to create edge',
      });
    }
  };

  const handleToggleEdgeBlock = async (edge: PathwayEdge) => {
    try {
      await updatePathwayEdge(edge.id, {
        isBlocked: !edge.isBlocked,
        blockReason: !edge.isBlocked ? 'Blocked by operator' : null,
      });
      pushToast({
        tone: 'success',
        title: `Edge ${edge.isBlocked ? 'unblocked' : 'blocked'}`,
      });
      await loadLayout();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Failed to update edge',
      });
    }
  };

  const handleSaveLocationSpatial = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingLoc) return;
    try {
      await updateLocationSpatial(editingLoc.id, {
        ...(locAisle.trim() ? { aisleCode: locAisle.trim() } : { aisleCode: null }),
        ...(locX.trim() ? { coordX: Number(locX) } : { coordX: null }),
        ...(locY.trim() ? { coordY: Number(locY) } : { coordY: null }),
        ...(locZ.trim() ? { coordZ: Number(locZ) } : { coordZ: null }),
        ...(locFacing ? { facingDirection: locFacing as FacingDirection } : { facingDirection: null }),
        ...(locNodeId ? { spatialNodeId: locNodeId } : { spatialNodeId: null }),
      });
      pushToast({ tone: 'success', title: `Updated ${editingLoc.locationCode} coordinates` });
      setEditingLoc(null);
      await loadLayout();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Failed to update location',
      });
    }
  };

  const handleCalculateRoute = async () => {
    const selected = Object.entries(simLocIds)
      .filter(([, v]) => v)
      .map(([id]) => id);
    if (!warehouseId || selected.length === 0) {
      pushToast({ tone: 'danger', title: 'Select at least one picking location' });
      return;
    }
    setSimRunning(true);
    try {
      const res = await calculatePickRoute({
        warehouseId,
        ...(simStartNodeId ? { startNodeId: simStartNodeId } : {}),
        locationIds: selected,
      });
      setSimResult(res);
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Route calculation failed',
      });
    } finally {
      setSimRunning(false);
    }
  };

  const nodes = layout?.nodes ?? [];
  const edges = layout?.edges ?? [];
  const locations = layout?.locations ?? [];
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const maxX = Math.max(20, ...nodes.map((n) => n.coordX + 5));
  const maxY = Math.max(15, ...nodes.map((n) => n.coordY + 5));

  const highlightedEdgePairs = new Set<string>();
  if (simResult && simResult.pathNodeIds.length > 1) {
    for (let i = 0; i < simResult.pathNodeIds.length - 1; i += 1) {
      const a = simResult.pathNodeIds[i]!;
      const b = simResult.pathNodeIds[i + 1]!;
      highlightedEdgePairs.add(`${a}:${b}`);
      highlightedEdgePairs.add(`${b}:${a}`);
    }
  }

  const nodeColumns: ColumnDef<PathwayNode>[] = [
    { key: 'code', header: 'Node Code', render: (n) => <span className="font-mono font-medium">{n.nodeCode}</span> },
    { key: 'type', header: 'Type', render: (n) => n.nodeType.replace(/_/g, ' ') },
    { key: 'coords', header: 'Coords (X, Y m)', render: (n) => `(${n.coordX}, ${n.coordY})` },
    { key: 'start', header: 'Start Point', render: (n) => (n.isStartPoint ? <StatusBadge tone="success">Start</StatusBadge> : '—') },
  ];

  const edgeColumns: ColumnDef<PathwayEdge>[] = [
    { key: 'pair', header: 'Pathway', render: (e) => <span className="font-mono">{e.fromNodeCode} ↔ {e.toNodeCode}</span> },
    { key: 'dist', header: 'Distance (m)', render: (e) => `${e.distanceM} m` },
    { key: 'status', header: 'Status', render: (e) => <StatusBadge tone={e.isBlocked ? 'danger' : 'success'}>{e.isBlocked ? 'Blocked' : 'Open'}</StatusBadge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (e) =>
        canEdit ? (
          <Button size="sm" variant="secondary" onClick={() => void handleToggleEdgeBlock(e)}>
            {e.isBlocked ? 'Unblock' : 'Block'}
          </Button>
        ) : null,
    },
  ];

  const locColumns: ColumnDef<LocationSpatialInfo>[] = [
    { key: 'code', header: 'Location', render: (l) => <span className="font-mono font-medium">{l.locationCode}</span> },
    { key: 'aisle', header: 'Aisle', render: (l) => l.aisleCode ?? '—' },
    {
      key: 'coords',
      header: 'Coords (X, Y, Z m)',
      render: (l) => (l.coordX !== null && l.coordY !== null ? `(${l.coordX}, ${l.coordY}, ${l.coordZ ?? 0})` : 'Unmapped'),
    },
    { key: 'node', header: 'Pathway Node', render: (l) => l.spatialNodeCode ?? '—' },
    {
      key: 'actions',
      header: 'Actions',
      render: (l) =>
        canEdit ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setEditingLoc(l);
              setLocAisle(l.aisleCode ?? '');
              setLocX(l.coordX !== null ? String(l.coordX) : '');
              setLocY(l.coordY !== null ? String(l.coordY) : '');
              setLocZ(l.coordZ !== null ? String(l.coordZ) : '');
              setLocFacing(l.facingDirection ?? '');
              setLocNodeId(l.spatialNodeId ?? '');
            }}
          >
            Edit Spatial
          </Button>
        ) : null,
    },
  ];

  return (
    <AppShell
      title="Spatial Mapping & Pick-Path Routing"
      subtitle="Manage warehouse-local coordinates, traversable pathway graphs, and Dijkstra / TSP pick-path optimization."
      breadcrumbs={[{ label: 'Master Data & Setup' }, { label: 'Spatial & Routing' }]}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="w-64">
            <FormField id="route-wh" label="Warehouse">
              <Select
                id="route-wh"
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value);
                  setSimResult(null);
                  setSimLocIds({});
                }}
                options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
              />
            </FormField>
          </div>
          {canEdit && warehouseId && (
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setNodeOpen(true)}>
                Add Pathway Node
              </Button>
              <Button
                variant="primary"
                disabled={nodes.length < 2}
                onClick={() => setEdgeOpen(true)}
              >
                Add Pathway Edge
              </Button>
            </div>
          )}
        </div>

        {layout && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Mapped Locations</div>
              <div className="mt-1 text-xl font-semibold">
                {layout.stats.mappedLocations} / {layout.stats.totalStorableLocations}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Active Nodes</div>
              <div className="mt-1 text-xl font-semibold">{layout.stats.activeNodes}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Open Pathways</div>
              <div className="mt-1 text-xl font-semibold text-emerald-600">{layout.stats.activeEdges}</div>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-xs text-slate-500">Blocked Pathways</div>
              <div className="mt-1 text-xl font-semibold text-red-600">{layout.stats.blockedEdges}</div>
            </div>
          </div>
        )}

        {nodes.length > 0 && (
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-2 text-sm font-semibold text-slate-800">
              Warehouse Floor-Plan Graph (Coordinates in Meters)
            </div>
            <svg
              viewBox={`-2 -2 ${maxX + 4} ${maxY + 4}`}
              className="h-64 w-full rounded border border-slate-200 bg-slate-50"
            >
              {edges.map((e) => {
                const a = nodeById.get(e.fromNodeId);
                const b = nodeById.get(e.toNodeId);
                if (!a || !b) return null;
                const onRoute = highlightedEdgePairs.has(`${e.fromNodeId}:${e.toNodeId}`);
                return (
                  <line
                    key={e.id}
                    x1={a.coordX}
                    y1={a.coordY}
                    x2={b.coordX}
                    y2={b.coordY}
                    stroke={e.isBlocked ? '#ef4444' : onRoute ? '#2563eb' : '#94a3b8'}
                    strokeWidth={onRoute ? 0.55 : 0.25}
                    strokeDasharray={e.isBlocked ? '0.6 0.4' : undefined}
                  />
                );
              })}
              {nodes.map((n) => (
                <g key={n.id}>
                  <circle
                    cx={n.coordX}
                    cy={n.coordY}
                    r={n.isStartPoint ? 0.85 : 0.55}
                    fill={n.isStartPoint ? '#10b981' : '#0f172a'}
                  />
                  <text
                    x={n.coordX + 0.8}
                    y={n.coordY + 0.3}
                    fontSize="1.1"
                    fill="#334155"
                  >
                    {n.nodeCode}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        )}

        <Tabs
          activeId={activeTab}
          onChange={(id) => setActiveTab(id as 'graph' | 'locations' | 'simulator')}
          items={[
            { id: 'graph', label: `Pathway Graph (${nodes.length} nodes / ${edges.length} edges)` },
            { id: 'locations', label: `Location Coordinates (${locations.length})` },
            { id: 'simulator', label: 'Route Simulator & Comparison' },
          ]}
        />

        {loading ? (
          <LoadingState message="Loading warehouse spatial layout..." />
        ) : error ? (
          <ErrorState
            title="Failed to load layout"
            description={error}
            actionLabel="Retry"
            onAction={() => void loadLayout()}
          />
        ) : activeTab === 'graph' ? (
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-2 text-sm font-semibold">Pathway Nodes</h3>
              {nodes.length === 0 ? (
                <EmptyState title="No pathway nodes" description="Add start/aisle nodes to build the graph." />
              ) : (
                <DataTable columns={nodeColumns} rows={nodes} getRowKey={(n) => n.id} />
              )}
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold">Pathway Edges</h3>
              {edges.length === 0 ? (
                <EmptyState title="No pathway edges" description="Connect nodes to model traversable aisles." />
              ) : (
                <DataTable columns={edgeColumns} rows={edges} getRowKey={(e) => e.id} />
              )}
            </div>
          </div>
        ) : activeTab === 'locations' ? (
          locations.length === 0 ? (
            <EmptyState title="No storable locations" description="Create WH-01 bin locations first." />
          ) : (
            <DataTable columns={locColumns} rows={locations} getRowKey={(l) => l.id} />
          )
        ) : (
          <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-64">
                <FormField id="sim-start" label="Start Node">
                  <Select
                    id="sim-start"
                    value={simStartNodeId}
                    onChange={(e) => setSimStartNodeId(e.target.value)}
                    options={nodes.map((n) => ({ value: n.id, label: `${n.nodeCode} (${n.nodeType})` }))}
                  />
                </FormField>
              </div>
              <Button variant="primary" disabled={simRunning} onClick={() => void handleCalculateRoute()}>
                {simRunning ? 'Calculating...' : 'Calculate Optimal Route'}
              </Button>
            </div>

            <div className="max-h-48 space-y-1 overflow-y-auto rounded border border-slate-200 p-3">
              <div className="text-xs font-semibold uppercase text-slate-500">
                Select Target Pick Locations
              </div>
              {locations.map((l) => (
                <Checkbox
                  key={l.id}
                  id={`sim-loc-${l.id}`}
                  label={`${l.locationCode}${l.spatialNodeCode ? ` (Node: ${l.spatialNodeCode})` : ' (Unmapped)'}`}
                  checked={Boolean(simLocIds[l.id])}
                  onChange={(e) =>
                    setSimLocIds((prev) => ({ ...prev, [l.id]: e.target.checked }))
                  }
                />
              ))}
            </div>

            {simResult && (
              <div className="space-y-2 rounded border border-slate-200 bg-slate-50 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={simResult.routeMode === 'spatial_optimized' ? 'success' : 'warning'}>
                    {simResult.routeMode === 'spatial_optimized' ? 'Spatially Optimized' : 'Fallback (Code Order)'}
                  </StatusBadge>
                  <span className="text-xs text-slate-600">Algorithm: {simResult.algorithmUsed}</span>
                </div>
                {simResult.routeMode === 'spatial_optimized' ? (
                  <div className="grid grid-cols-3 gap-3 pt-1">
                    <div>Optimized Distance: <strong>{simResult.totalDistanceM} m</strong></div>
                    <div>Code-Order Baseline: <strong>{simResult.baselineCodeOrderDistanceM ?? '—'} m</strong></div>
                    <div>Distance Saved: <strong>{simResult.distanceSavedM ?? 0} m</strong></div>
                  </div>
                ) : (
                  <Alert tone="warning" title="Spatial Optimization Incomplete">
                    {[
                      simResult.missingLocationCodes.length > 0
                        ? `Unmapped locations: ${simResult.missingLocationCodes.join(', ')}`
                        : null,
                      simResult.unreachableLocationCodes.length > 0
                        ? `Unreachable locations: ${simResult.unreachableLocationCodes.join(', ')}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' • ') || 'Missing start node or spatial graph.'}
                  </Alert>
                )}
                <div>
                  Visit Sequence: <span className="font-mono">{simResult.orderedLocationCodes.join(' → ')}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <Drawer open={nodeOpen} onClose={() => setNodeOpen(false)} title="Add Pathway Node">
        <form className="space-y-3" onSubmit={(e) => void handleCreateNode(e)}>
          <FormField id="pn-code" label="Node Code" required>
            <Input id="pn-code" value={nodeCode} onChange={(e) => setNodeCode(e.target.value)} placeholder="N-STAGE-1" required />
          </FormField>
          <FormField id="pn-type" label="Node Type" required>
            <Select
              id="pn-type"
              value={nodeType}
              onChange={(e) => setNodeType(e.target.value as PathwayNodeType)}
              options={[
                { value: 'staging', label: 'Staging' },
                { value: 'aisle_entry', label: 'Aisle Entry' },
                { value: 'intersection', label: 'Intersection' },
                { value: 'waypoint', label: 'Waypoint' },
                { value: 'packing_station', label: 'Packing Station' },
                { value: 'dock', label: 'Dock' },
              ]}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField id="pn-x" label="Coord X (m)" required>
              <Input id="pn-x" type="number" step="0.1" min="0" value={nodeX} onChange={(e) => setNodeX(e.target.value)} required />
            </FormField>
            <FormField id="pn-y" label="Coord Y (m)" required>
              <Input id="pn-y" type="number" step="0.1" min="0" value={nodeY} onChange={(e) => setNodeY(e.target.value)} required />
            </FormField>
          </div>
          <Checkbox id="pn-start" label="Default Warehouse Start Point" checked={nodeStart} onChange={(e) => setNodeStart(e.target.checked)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setNodeOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Node</Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={edgeOpen} onClose={() => setEdgeOpen(false)} title="Add Pathway Edge">
        <form className="space-y-3" onSubmit={(e) => void handleCreateEdge(e)}>
          <FormField id="pe-from" label="From Node" required>
            <Select id="pe-from" value={fromNodeId} onChange={(e) => setFromNodeId(e.target.value)} options={nodes.map((n) => ({ value: n.id, label: n.nodeCode }))} />
          </FormField>
          <FormField id="pe-to" label="To Node" required>
            <Select id="pe-to" value={toNodeId} onChange={(e) => setToNodeId(e.target.value)} options={nodes.map((n) => ({ value: n.id, label: n.nodeCode }))} />
          </FormField>
          <FormField id="pe-dist" label="Distance (m, optional — auto-computes Euclidean)">
            <Input id="pe-dist" type="number" step="0.1" min="0.1" value={edgeDist} onChange={(e) => setEdgeDist(e.target.value)} />
          </FormField>
          <Checkbox id="pe-bidir" label="Bidirectional" checked={edgeBidir} onChange={(e) => setEdgeBidir(e.target.checked)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEdgeOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Edge</Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={Boolean(editingLoc)} onClose={() => setEditingLoc(null)} title={`Edit Spatial: ${editingLoc?.locationCode ?? ''}`}>
        <form className="space-y-3" onSubmit={(e) => void handleSaveLocationSpatial(e)}>
          <FormField id="ls-aisle" label="Aisle Code">
            <Input id="ls-aisle" value={locAisle} onChange={(e) => setLocAisle(e.target.value)} placeholder="A01" />
          </FormField>
          <div className="grid grid-cols-3 gap-2">
            <FormField id="ls-x" label="X (m)">
              <Input id="ls-x" type="number" step="0.1" min="0" value={locX} onChange={(e) => setLocX(e.target.value)} />
            </FormField>
            <FormField id="ls-y" label="Y (m)">
              <Input id="ls-y" type="number" step="0.1" min="0" value={locY} onChange={(e) => setLocY(e.target.value)} />
            </FormField>
            <FormField id="ls-z" label="Z (m)">
              <Input id="ls-z" type="number" step="0.1" min="0" value={locZ} onChange={(e) => setLocZ(e.target.value)} />
            </FormField>
          </div>
          <FormField id="ls-face" label="Facing Direction">
            <Select
              id="ls-face"
              value={locFacing}
              onChange={(e) => setLocFacing(e.target.value)}
              options={[
                { value: '', label: 'Unset' },
                { value: 'N', label: 'North' },
                { value: 'S', label: 'South' },
                { value: 'E', label: 'East' },
                { value: 'W', label: 'West' },
              ]}
            />
          </FormField>
          <FormField id="ls-node" label="Pathway Node">
            <Select
              id="ls-node"
              value={locNodeId}
              onChange={(e) => setLocNodeId(e.target.value)}
              options={[
                { value: '', label: 'Unmapped' },
                ...nodes.map((n) => ({ value: n.id, label: n.nodeCode })),
              ]}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setEditingLoc(null)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Coordinates</Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
