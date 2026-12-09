export interface CartonCandidate {
  id: string;
  name: string;
  cartonTypeCode: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  maxWeightKg: number;
  tareWeightKg: number;
}

export interface CartonizableItem {
  productId: string;
  sku: string;
  productName: string;
  quantity: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightKg: number;
  usedDefaultDims: boolean;
}

export interface RecommendedBox {
  boxIndex: number;
  templateId: string;
  boxName: string;
  cartonTypeCode: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  tareWeightKg: number;
  estimatedWeightKg: number;
  volumeUtilizationPct: number;
  items: Array<{ productId: string; sku: string; productName: string; quantity: number }>;
}

export interface CartonizationResult {
  totalItems: number;
  totalVolumeCm3: number;
  totalWeightKg: number;
  missingDimensionsSkus: string[];
  recommendedBoxes: RecommendedBox[];
}

export const DEFAULT_STANDARD_CARTONS: CartonCandidate[] = [
  {
    id: 'std-small',
    name: 'Small Box (25×18×10 cm)',
    cartonTypeCode: 'BOX-SM',
    lengthCm: 25,
    widthCm: 18,
    heightCm: 10,
    maxWeightKg: 10,
    tareWeightKg: 0.25,
  },
  {
    id: 'std-medium',
    name: 'Medium Box (40×30×25 cm)',
    cartonTypeCode: 'BOX-MD',
    lengthCm: 40,
    widthCm: 30,
    heightCm: 25,
    maxWeightKg: 25,
    tareWeightKg: 0.5,
  },
  {
    id: 'std-large',
    name: 'Large Master Box (60×40×40 cm)',
    cartonTypeCode: 'BOX-LG',
    lengthCm: 60,
    widthCm: 40,
    heightCm: 40,
    maxWeightKg: 40,
    tareWeightKg: 0.9,
  },
];

function sortedDims(l: number, w: number, h: number): [number, number, number] {
  const arr = [l, w, h].sort((a, b) => b - a);
  return [arr[0]!, arr[1]!, arr[2]!];
}

function itemFitsInBox(item: CartonizableItem, box: CartonCandidate): boolean {
  const [il, iw, ih] = sortedDims(item.lengthCm, item.widthCm, item.heightCm);
  const [bl, bw, bh] = sortedDims(box.lengthCm, box.widthCm, box.heightCm);
  return il <= bl && iw <= bw && ih <= bh && item.weightKg <= box.maxWeightKg;
}

export function recommendCartonsForItems(
  items: CartonizableItem[],
  candidatesInput: CartonCandidate[],
): CartonizationResult {
  const candidates = (candidatesInput.length > 0 ? candidatesInput : DEFAULT_STANDARD_CARTONS)
    .slice()
    .sort((a, b) => a.lengthCm * a.widthCm * a.heightCm - b.lengthCm * b.widthCm * b.heightCm);

  const missingDimensionsSkus = Array.from(
    new Set(items.filter((i) => i.usedDefaultDims).map((i) => i.sku)),
  );

  // Expand units (capped at 500 units for fast deterministic response)
  interface UnitItem {
    productId: string;
    sku: string;
    productName: string;
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    weightKg: number;
    volumeCm3: number;
  }
  const units: UnitItem[] = [];
  for (const item of items) {
    const qty = Math.max(0, Math.min(Math.ceil(item.quantity), 500));
    const vol = item.lengthCm * item.widthCm * item.heightCm;
    for (let i = 0; i < qty; i += 1) {
      units.push({
        productId: item.productId,
        sku: item.sku,
        productName: item.productName,
        lengthCm: item.lengthCm,
        widthCm: item.widthCm,
        heightCm: item.heightCm,
        weightKg: item.weightKg,
        volumeCm3: vol,
      });
    }
  }

  // Largest volume first (First-Fit Decreasing)
  units.sort((a, b) => b.volumeCm3 - a.volumeCm3);

  interface OpenBox {
    candidate: CartonCandidate;
    usedVolumeCm3: number;
    usedWeightKg: number;
    itemCounts: Map<string, { productId: string; sku: string; productName: string; quantity: number }>;
  }

  const openBoxes: OpenBox[] = [];
  const totalVol = units.reduce((s, u) => s + u.volumeCm3, 0);
  const totalWt = units.reduce((s, u) => s + u.weightKg, 0);

  for (const unit of units) {
    let placed = false;
    // Try placing into existing open box (with 85% realistic packing efficiency factor)
    for (const box of openBoxes) {
      const maxUsableVol = box.candidate.lengthCm * box.candidate.widthCm * box.candidate.heightCm * 0.85;
      const fitsGeom = itemFitsInBox(
        { ...unit, quantity: 1, usedDefaultDims: false },
        box.candidate,
      );
      if (
        fitsGeom &&
        box.usedVolumeCm3 + unit.volumeCm3 <= maxUsableVol &&
        box.usedWeightKg + unit.weightKg <= box.candidate.maxWeightKg
      ) {
        box.usedVolumeCm3 += unit.volumeCm3;
        box.usedWeightKg += unit.weightKg;
        const prev = box.itemCounts.get(unit.productId);
        if (prev) prev.quantity += 1;
        else {
          box.itemCounts.set(unit.productId, {
            productId: unit.productId,
            sku: unit.sku,
            productName: unit.productName,
            quantity: 1,
          });
        }
        placed = true;
        break;
      }
    }

    if (!placed) {
      // Pick smallest candidate that can fit this unit (plus remaining volume hint if multiple units)
      const chosen =
        candidates.find((c) =>
          itemFitsInBox({ ...unit, quantity: 1, usedDefaultDims: false }, c),
        ) ?? candidates[candidates.length - 1]!;

      const itemCounts = new Map<
        string,
        { productId: string; sku: string; productName: string; quantity: number }
      >();
      itemCounts.set(unit.productId, {
        productId: unit.productId,
        sku: unit.sku,
        productName: unit.productName,
        quantity: 1,
      });

      openBoxes.push({
        candidate: chosen,
        usedVolumeCm3: unit.volumeCm3,
        usedWeightKg: unit.weightKg,
        itemCounts,
      });
    }
  }

  const recommendedBoxes: RecommendedBox[] = openBoxes.map((box, idx) => {
    const boxVol = box.candidate.lengthCm * box.candidate.widthCm * box.candidate.heightCm;
    const utilPct = boxVol > 0 ? Math.min(100, Math.round((box.usedVolumeCm3 / boxVol) * 1000) / 10) : 0;
    return {
      boxIndex: idx + 1,
      templateId: box.candidate.id,
      boxName: box.candidate.name,
      cartonTypeCode: box.candidate.cartonTypeCode,
      lengthCm: box.candidate.lengthCm,
      widthCm: box.candidate.widthCm,
      heightCm: box.candidate.heightCm,
      tareWeightKg: box.candidate.tareWeightKg,
      estimatedWeightKg: Math.round((box.usedWeightKg + box.candidate.tareWeightKg) * 1000) / 1000,
      volumeUtilizationPct: utilPct,
      items: Array.from(box.itemCounts.values()),
    };
  });

  return {
    totalItems: units.length,
    totalVolumeCm3: Math.round(totalVol * 100) / 100,
    totalWeightKg: Math.round(totalWt * 1000) / 1000,
    missingDimensionsSkus,
    recommendedBoxes,
  };
}
