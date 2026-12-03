import type {
  CartonPlacement,
  CartonRejectionReason,
  CartonType,
  PackedCartonResult,
} from '@ops/contracts';

export interface CartonizableItemInput {
  productId: string;
  skuCode: string;
  qty: number;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  weightKg: number | null;
  isFragile: boolean;
  isStackable: boolean;
  allowRotation: boolean;
}

interface UnitBox {
  productId: string;
  skuCode: string;
  l: number;
  w: number;
  h: number;
  weightKg: number;
  isFragile: boolean;
  isStackable: boolean;
  allowRotation: boolean;
}

interface PlacedBox {
  x: number;
  y: number;
  z: number;
  l: number;
  w: number;
  h: number;
  isFragile: boolean;
  isStackable: boolean;
  placement: CartonPlacement;
}

function getOrientations(box: UnitBox): Array<[number, number, number]> {
  const { l, w, h } = box;
  const raw: Array<[number, number, number]> =
    box.allowRotation && box.isStackable
      ? [
          [l, w, h],
          [l, h, w],
          [w, l, h],
          [w, h, l],
          [h, l, w],
          [h, w, l],
        ]
      : [
          [l, w, h],
          [w, l, h],
        ];

  const seen = new Set<string>();
  const unique: Array<[number, number, number]> = [];
  for (const dims of raw) {
    const key = dims.join('x');
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(dims);
    }
  }
  return unique;
}

function boxesOverlap3D(
  a: { x: number; y: number; z: number; l: number; w: number; h: number },
  b: { x: number; y: number; z: number; l: number; w: number; h: number },
): boolean {
  return (
    a.x < b.x + b.l - 1e-6 &&
    a.x + a.l > b.x + 1e-6 &&
    a.y < b.y + b.w - 1e-6 &&
    a.y + a.w > b.y + 1e-6 &&
    a.z < b.z + b.h - 1e-6 &&
    a.z + a.h > b.z + 1e-6
  );
}

function violatesFragileSupport(
  cand: { x: number; y: number; z: number; l: number; w: number },
  placed: PlacedBox[],
): boolean {
  if (cand.z <= 1e-6) return false;
  for (const p of placed) {
    if (!p.isFragile && p.isStackable) continue;
    const touchesTop = Math.abs(cand.z - (p.z + p.h)) < 1e-4;
    const xyOverlap =
      cand.x < p.x + p.l - 1e-6 &&
      cand.x + cand.l > p.x + 1e-6 &&
      cand.y < p.y + p.w - 1e-6 &&
      cand.y + cand.w > p.y + 1e-6;
    if (touchesTop && xyOverlap) {
      return true;
    }
  }
  return false;
}

function tryPackIntoCarton(
  units: UnitBox[],
  carton: CartonType,
): {
  packed: UnitBox[];
  unpacked: UnitBox[];
  result: PackedCartonResult | null;
  failureReason: string | null;
} {
  const scale = Math.cbrt(Math.max(0.1, 1 - carton.bufferPercent / 100));
  const maxL = Number((carton.internalLengthCm * scale).toFixed(3));
  const maxW = Number((carton.internalWidthCm * scale).toFixed(3));
  const maxH = Number((carton.internalHeightCm * scale).toFixed(3));
  const usableVol = maxL * maxW * maxH;

  const placed: PlacedBox[] = [];
  const packed: UnitBox[] = [];
  const unpacked: UnitBox[] = [];
  let currentWeight = carton.tareWeightKg;
  let packedVol = 0;

  // Candidate extreme points
  const points: Array<[number, number, number]> = [[0, 0, 0]];

  for (const unit of units) {
    if (currentWeight + unit.weightKg > carton.maxWeightKg + 1e-6) {
      unpacked.push(unit);
      continue;
    }

    const orientations = getOrientations(unit);
    let chosen: PlacedBox | null = null;

    // Sort candidate extreme points: lowest z, then lowest y, then lowest x
    points.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);

    for (const [px, py, pz] of points) {
      for (const [ol, ow, oh] of orientations) {
        if (px + ol > maxL + 1e-6 || py + ow > maxW + 1e-6 || pz + oh > maxH + 1e-6) {
          continue;
        }
        const cand = { x: px, y: py, z: pz, l: ol, w: ow, h: oh };
        if (placed.some((p) => boxesOverlap3D(cand, p))) {
          continue;
        }
        if (violatesFragileSupport(cand, placed)) {
          continue;
        }
        chosen = {
          ...cand,
          isFragile: unit.isFragile,
          isStackable: unit.isStackable,
          placement: {
            productId: unit.productId,
            skuCode: unit.skuCode,
            x: Number(px.toFixed(2)),
            y: Number(py.toFixed(2)),
            z: Number(pz.toFixed(2)),
            lengthCm: ol,
            widthCm: ow,
            heightCm: oh,
            weightKg: unit.weightKg,
            isFragile: unit.isFragile,
          },
        };
        break;
      }
      if (chosen) break;
    }

    if (chosen) {
      placed.push(chosen);
      packed.push(unit);
      currentWeight += unit.weightKg;
      packedVol += chosen.l * chosen.w * chosen.h;
      points.push(
        [chosen.x + chosen.l, chosen.y, chosen.z],
        [chosen.x, chosen.y + chosen.w, chosen.z],
        [chosen.x, chosen.y, chosen.z + chosen.h],
      );
    } else {
      unpacked.push(unit);
    }
  }

  if (packed.length === 0) {
    return {
      packed: [],
      unpacked,
      result: null,
      failureReason: `No items fit within ${maxL}x${maxW}x${maxH}cm (usable after ${carton.bufferPercent}% buffer) or max weight ${carton.maxWeightKg}kg.`,
    };
  }

  const utilPct = Math.min(100, Number(((packedVol / usableVol) * 100).toFixed(2)));
  return {
    packed,
    unpacked,
    result: {
      cartonTypeId: carton.id,
      cartonCode: carton.cartonCode,
      cartonName: carton.name,
      volumetricUtilizationPct: utilPct,
      packedWeightKg: Number((currentWeight - carton.tareWeightKg).toFixed(4)),
      totalWeightWithTareKg: Number(currentWeight.toFixed(4)),
      maxWeightKg: carton.maxWeightKg,
      itemCount: packed.length,
      placements: placed.map((p) => p.placement),
    },
    failureReason:
      unpacked.length > 0
        ? `${unpacked.length} unit(s) did not fit due to 3D geometry or ${carton.maxWeightKg}kg weight limit.`
        : null,
  };
}

export function compute3DCartonizationPlan(params: {
  items: CartonizableItemInput[];
  cartonTypes: CartonType[];
}): {
  fits: boolean;
  cartons: PackedCartonResult[];
  rejectionReasons: CartonRejectionReason[];
  missingDimensionSkus: string[];
  totalItemsCount: number;
  totalWeightKg: number;
  totalItemVolumeCm3: number;
} {
  const missingDimensionSkus: string[] = [];
  const units: UnitBox[] = [];
  let totalWeightKg = 0;
  let totalItemVolumeCm3 = 0;

  for (const item of params.items) {
    if (
      item.lengthCm === null ||
      item.widthCm === null ||
      item.heightCm === null ||
      item.weightKg === null ||
      item.lengthCm <= 0 ||
      item.widthCm <= 0 ||
      item.heightCm <= 0 ||
      item.weightKg <= 0
    ) {
      if (!missingDimensionSkus.includes(item.skuCode)) {
        missingDimensionSkus.push(item.skuCode);
      }
      continue;
    }
    const count = Math.max(1, Math.round(item.qty));
    for (let i = 0; i < count; i += 1) {
      units.push({
        productId: item.productId,
        skuCode: item.skuCode,
        l: item.lengthCm,
        w: item.widthCm,
        h: item.heightCm,
        weightKg: item.weightKg,
        isFragile: item.isFragile,
        isStackable: item.isStackable,
        allowRotation: item.allowRotation,
      });
      totalWeightKg += item.weightKg;
      totalItemVolumeCm3 += item.lengthCm * item.widthCm * item.heightCm;
    }
  }

  if (missingDimensionSkus.length > 0 || units.length === 0 || params.cartonTypes.length === 0) {
    return {
      fits: false,
      cartons: [],
      rejectionReasons:
        params.cartonTypes.length === 0
          ? [{ cartonCode: 'NONE', reason: 'No active carton types configured for warehouse.' }]
          : missingDimensionSkus.map((sku) => ({
              cartonCode: 'VALIDATION',
              reason: `SKU ${sku} is missing valid positive 3D dimensions or weight.`,
            })),
      missingDimensionSkus,
      totalItemsCount: units.length,
      totalWeightKg: Number(totalWeightKg.toFixed(4)),
      totalItemVolumeCm3: Number(totalItemVolumeCm3.toFixed(2)),
    };
  }

  // Sort units: non-fragile first, stackable first, largest volume first
  units.sort((a, b) => {
    if (a.isFragile !== b.isFragile) return a.isFragile ? 1 : -1;
    if (a.isStackable !== b.isStackable) return a.isStackable ? -1 : 1;
    return b.l * b.w * b.h - a.l * a.w * a.h;
  });

  // Sort cartons smallest internal volume first for single-carton best fit
  const sortedCartons = [...params.cartonTypes]
    .filter((c) => c.isActive)
    .sort(
      (a, b) =>
        a.internalLengthCm * a.internalWidthCm * a.internalHeightCm -
        b.internalLengthCm * b.internalWidthCm * b.internalHeightCm,
    );

  const rejectionReasons: CartonRejectionReason[] = [];

  // 1. Try single-carton fit (smallest carton first)
  for (const carton of sortedCartons) {
    const attempt = tryPackIntoCarton(units, carton);
    if (attempt.result && attempt.unpacked.length === 0) {
      return {
        fits: true,
        cartons: [attempt.result],
        rejectionReasons,
        missingDimensionSkus: [],
        totalItemsCount: units.length,
        totalWeightKg: Number(totalWeightKg.toFixed(4)),
        totalItemVolumeCm3: Number(totalItemVolumeCm3.toFixed(2)),
      };
    }
    if (attempt.failureReason) {
      rejectionReasons.push({ cartonCode: carton.cartonCode, reason: attempt.failureReason });
    }
  }

  // 2. Multi-carton packing using largest-to-smallest cartons
  const largestFirst = [...sortedCartons].reverse();
  const multiCartons: PackedCartonResult[] = [];
  let remaining = [...units];
  let safetyCounter = 0;

  while (remaining.length > 0 && safetyCounter < 50) {
    safetyCounter += 1;
    let bestAttempt: ReturnType<typeof tryPackIntoCarton> | null = null;
    for (const carton of largestFirst) {
      const attempt = tryPackIntoCarton(remaining, carton);
      if (attempt.result && attempt.packed.length > 0) {
        bestAttempt = attempt;
        break;
      }
    }
    if (!bestAttempt || !bestAttempt.result) {
      return {
        fits: false,
        cartons: multiCartons,
        rejectionReasons: [
          ...rejectionReasons,
          {
            cartonCode: 'MULTI_CARTON',
            reason: `Remaining ${remaining.length} unit(s) exceed all available carton 3D dimensions or weight limits.`,
          },
        ],
        missingDimensionSkus: [],
        totalItemsCount: units.length,
        totalWeightKg: Number(totalWeightKg.toFixed(4)),
        totalItemVolumeCm3: Number(totalItemVolumeCm3.toFixed(2)),
      };
    }
    multiCartons.push(bestAttempt.result);
    remaining = bestAttempt.unpacked;
  }

  return {
    fits: remaining.length === 0,
    cartons: multiCartons,
    rejectionReasons,
    missingDimensionSkus: [],
    totalItemsCount: units.length,
    totalWeightKg: Number(totalWeightKg.toFixed(4)),
    totalItemVolumeCm3: Number(totalItemVolumeCm3.toFixed(2)),
  };
}
