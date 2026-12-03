import type { RouteResult } from '@ops/contracts';

export interface GraphNode {
  id: string;
  nodeCode: string;
  coordX: number;
  coordY: number;
  isStartPoint: boolean;
  isActive: boolean;
}

export interface GraphEdge {
  fromNodeId: string;
  toNodeId: string;
  distanceM: number;
  isBidirectional: boolean;
  isBlocked: boolean;
  penaltyFactor: number;
}

export interface TargetStop {
  locationId: string;
  locationCode: string;
  spatialNodeId: string | null;
}

interface AdjEntry {
  to: string;
  cost: number;
}

export interface ShortestPathResult {
  distance: number;
  path: string[];
}

function buildAdjacency(nodes: GraphNode[], edges: GraphEdge[]): Map<string, AdjEntry[]> {
  const activeNodeIds = new Set(nodes.filter((n) => n.isActive).map((n) => n.id));
  const adj = new Map<string, AdjEntry[]>();
  for (const id of activeNodeIds) adj.set(id, []);

  for (const e of edges) {
    if (e.isBlocked) continue;
    if (!activeNodeIds.has(e.fromNodeId) || !activeNodeIds.has(e.toNodeId)) continue;
    const cost = Math.round(e.distanceM * e.penaltyFactor * 1000) / 1000;
    adj.get(e.fromNodeId)!.push({ to: e.toNodeId, cost });
    if (e.isBidirectional) {
      adj.get(e.toNodeId)!.push({ to: e.fromNodeId, cost });
    }
  }
  return adj;
}

/**
 * Deterministic Dijkstra shortest path between two active pathway nodes.
 * Returns null when destination is unreachable.
 */
export function computeShortestPath(
  adj: Map<string, AdjEntry[]>,
  startId: string,
  endId: string,
): ShortestPathResult | null {
  if (!adj.has(startId) || !adj.has(endId)) return null;
  if (startId === endId) return { distance: 0, path: [startId] };

  const dist = new Map<string, number>();
  const prev = new Map<string, string>();
  const visited = new Set<string>();
  const queue: Array<{ id: string; d: number }> = [{ id: startId, d: 0 }];
  dist.set(startId, 0);

  while (queue.length > 0) {
    queue.sort((a, b) => a.d - b.d || a.id.localeCompare(b.id));
    const current = queue.shift()!;
    if (visited.has(current.id)) continue;
    visited.add(current.id);
    if (current.id === endId) break;

    for (const edge of adj.get(current.id) ?? []) {
      if (visited.has(edge.to)) continue;
      const alt = current.d + edge.cost;
      const best = dist.get(edge.to);
      if (best === undefined || alt < best) {
        dist.set(edge.to, alt);
        prev.set(edge.to, current.id);
        queue.push({ id: edge.to, d: alt });
      }
    }
  }

  const total = dist.get(endId);
  if (total === undefined) return null;

  const path: string[] = [];
  let cur: string | undefined = endId;
  while (cur) {
    path.unshift(cur);
    cur = prev.get(cur);
  }
  return { distance: Math.round(total * 1000) / 1000, path };
}

/**
 * Deterministic multi-stop route solver:
 * - Exact Held-Karp (dynamic programming over subsets) for <= 8 unique stop nodes.
 * - Nearest-Neighbor + 2-Opt deterministic local search for > 8 stops.
 * Explicitly falls back to location_code ascending order if any stop is unmapped or unreachable.
 */
export function solveMultiStopRoute(params: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  startNodeId?: string | null;
  stops: TargetStop[];
}): RouteResult {
  const sortedBaseline = [...params.stops].sort((a, b) =>
    a.locationCode.localeCompare(b.locationCode),
  );

  const startNode =
    (params.startNodeId
      ? params.nodes.find((n) => n.id === params.startNodeId && n.isActive)
      : undefined) ??
    params.nodes.find((n) => n.isStartPoint && n.isActive) ??
    null;

  const missingLocationCodes = sortedBaseline
    .filter((s) => !s.spatialNodeId)
    .map((s) => s.locationCode);

  if (!startNode || missingLocationCodes.length > 0) {
    return {
      routeMode: 'fallback_code_order',
      algorithmUsed: 'fallback_code_order',
      startNodeId: startNode?.id ?? null,
      startNodeCode: startNode?.nodeCode ?? null,
      totalDistanceM: null,
      baselineCodeOrderDistanceM: null,
      distanceSavedM: null,
      orderedLocationIds: sortedBaseline.map((s) => s.locationId),
      orderedLocationCodes: sortedBaseline.map((s) => s.locationCode),
      pathNodeIds: [],
      missingLocationCodes,
      unreachableLocationCodes: [],
    };
  }

  const adj = buildAdjacency(params.nodes, params.edges);
  const uniqueStopNodeIds = Array.from(
    new Set(sortedBaseline.map((s) => s.spatialNodeId!)),
  );

  // Compute all-pairs shortest paths among [startNode, ...uniqueStopNodeIds]
  const allNodeIds = [startNode.id, ...uniqueStopNodeIds.filter((id) => id !== startNode.id)];
  const spCache = new Map<string, ShortestPathResult>();
  const unreachableNodeIds = new Set<string>();

  for (const from of allNodeIds) {
    for (const to of allNodeIds) {
      if (from === to) {
        spCache.set(`${from}->${to}`, { distance: 0, path: [from] });
        continue;
      }
      const sp = computeShortestPath(adj, from, to);
      if (sp) {
        spCache.set(`${from}->${to}`, sp);
      } else if (from === startNode.id) {
        unreachableNodeIds.add(to);
      }
    }
  }

  const unreachableLocationCodes = sortedBaseline
    .filter((s) => unreachableNodeIds.has(s.spatialNodeId!))
    .map((s) => s.locationCode);

  if (unreachableLocationCodes.length > 0) {
    return {
      routeMode: 'fallback_code_order',
      algorithmUsed: 'fallback_code_order',
      startNodeId: startNode.id,
      startNodeCode: startNode.nodeCode,
      totalDistanceM: null,
      baselineCodeOrderDistanceM: null,
      distanceSavedM: null,
      orderedLocationIds: sortedBaseline.map((s) => s.locationId),
      orderedLocationCodes: sortedBaseline.map((s) => s.locationCode),
      pathNodeIds: [],
      missingLocationCodes: [],
      unreachableLocationCodes,
    };
  }

  // Compute baseline distance (visiting in locationCode ASC order)
  const baselineNodeSeq = sortedBaseline.map((s) => s.spatialNodeId!);
  let baselineDist = 0;
  let prevNode = startNode.id;
  for (const nId of baselineNodeSeq) {
    const seg = spCache.get(`${prevNode}->${nId}`);
    if (!seg) {
      baselineDist = Infinity;
      break;
    }
    baselineDist += seg.distance;
    prevNode = nId;
  }

  // Solve optimal/near-optimal visit order of uniqueStopNodeIds
  const stopNodes = uniqueStopNodeIds.filter((id) => id !== startNode.id);
  let orderedNodeIds: string[] = [];
  let algorithmUsed: 'dijkstra_exact_tsp' | 'dijkstra_nn_2opt' = 'dijkstra_exact_tsp';

  if (stopNodes.length === 0) {
    orderedNodeIds = [startNode.id];
  } else if (stopNodes.length <= 8) {
    algorithmUsed = 'dijkstra_exact_tsp';
    const n = stopNodes.length;
    const fullMask = (1 << n) - 1;
    const dp = new Map<string, { cost: number; order: number[] }>();

    for (let i = 0; i < n; i += 1) {
      const seg = spCache.get(`${startNode.id}->${stopNodes[i]}`);
      if (seg) {
        dp.set(`${1 << i}:${i}`, { cost: seg.distance, order: [i] });
      }
    }

    for (let mask = 1; mask <= fullMask; mask += 1) {
      for (let last = 0; last < n; last += 1) {
        if ((mask & (1 << last)) === 0) continue;
        const cur = dp.get(`${mask}:${last}`);
        if (!cur) continue;
        for (let next = 0; next < n; next += 1) {
          if ((mask & (1 << next)) !== 0) continue;
          const seg = spCache.get(`${stopNodes[last]}->${stopNodes[next]}`);
          if (!seg) continue;
          const nextMask = mask | (1 << next);
          const nextCost = cur.cost + seg.distance;
          const key = `${nextMask}:${next}`;
          const existing = dp.get(key);
          if (!existing || nextCost < existing.cost) {
            dp.set(key, { cost: nextCost, order: [...cur.order, next] });
          }
        }
      }
    }

    let bestFinal: { cost: number; order: number[] } | null = null;
    for (let last = 0; last < n; last += 1) {
      const cand = dp.get(`${fullMask}:${last}`);
      if (cand && (!bestFinal || cand.cost < bestFinal.cost)) {
        bestFinal = cand;
      }
    }

    orderedNodeIds = bestFinal
      ? bestFinal.order.map((idx) => stopNodes[idx]!)
      : stopNodes;
  } else {
    algorithmUsed = 'dijkstra_nn_2opt';
    const unvisited = new Set(stopNodes);
    let cur = startNode.id;
    while (unvisited.size > 0) {
      let bestNext: string | null = null;
      let bestDist = Infinity;
      for (const cand of unvisited) {
        const d = spCache.get(`${cur}->${cand}`)?.distance ?? Infinity;
        if (d < bestDist) {
          bestDist = d;
          bestNext = cand;
        }
      }
      if (!bestNext) break;
      orderedNodeIds.push(bestNext);
      unvisited.delete(bestNext);
      cur = bestNext;
    }

    // 2-Opt improvement pass
    const routeCost = (seq: string[]): number => {
      let sum = 0;
      let p = startNode.id;
      for (const s of seq) {
        sum += spCache.get(`${p}->${s}`)?.distance ?? 1e9;
        p = s;
      }
      return sum;
    };

    let improved = true;
    while (improved) {
      improved = false;
      const baseCost = routeCost(orderedNodeIds);
      for (let i = 0; i < orderedNodeIds.length - 1; i += 1) {
        for (let k = i + 1; k < orderedNodeIds.length; k += 1) {
          const candidate = [
            ...orderedNodeIds.slice(0, i),
            ...orderedNodeIds.slice(i, k + 1).reverse(),
            ...orderedNodeIds.slice(k + 1),
          ];
          if (routeCost(candidate) + 1e-6 < baseCost) {
            orderedNodeIds = candidate;
            improved = true;
            break;
          }
        }
        if (improved) break;
      }
    }
  }

  // Reconstruct full node-by-node path and map back to target locations
  const pathNodeIds: string[] = [startNode.id];
  let totalDistanceM = 0;
  let curId = startNode.id;
  for (const stopNodeId of orderedNodeIds) {
    if (stopNodeId === curId) continue;
    const sp = spCache.get(`${curId}->${stopNodeId}`);
    if (sp) {
      totalDistanceM += sp.distance;
      pathNodeIds.push(...sp.path.slice(1));
    }
    curId = stopNodeId;
  }

  // Order locations according to orderedNodeIds (preserving locationCode tie-breaker)
  const nodeVisitOrder = new Map<string, number>();
  nodeVisitOrder.set(startNode.id, 0);
  orderedNodeIds.forEach((nId, idx) => nodeVisitOrder.set(nId, idx + 1));

  const orderedStops = [...sortedBaseline].sort((a, b) => {
    const oa = nodeVisitOrder.get(a.spatialNodeId!) ?? 999999;
    const ob = nodeVisitOrder.get(b.spatialNodeId!) ?? 999999;
    if (oa !== ob) return oa - ob;
    return a.locationCode.localeCompare(b.locationCode);
  });

  const roundedTotal = Math.round(totalDistanceM * 1000) / 1000;
  const roundedBaseline = Number.isFinite(baselineDist)
    ? Math.round(baselineDist * 1000) / 1000
    : null;
  const distanceSavedM =
    roundedBaseline !== null
      ? Math.round((roundedBaseline - roundedTotal) * 1000) / 1000
      : null;

  return {
    routeMode: 'spatial_optimized',
    algorithmUsed,
    startNodeId: startNode.id,
    startNodeCode: startNode.nodeCode,
    totalDistanceM: roundedTotal,
    baselineCodeOrderDistanceM: roundedBaseline,
    distanceSavedM,
    orderedLocationIds: orderedStops.map((s) => s.locationId),
    orderedLocationCodes: orderedStops.map((s) => s.locationCode),
    pathNodeIds,
    missingLocationCodes: [],
    unreachableLocationCodes: [],
  };
}
