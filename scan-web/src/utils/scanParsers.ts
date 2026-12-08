import type { Location } from '@ops/contracts';
import { listWarehouseLocations, listWarehouses } from '../services/scanApi.js';

export interface ParsedLocationScan {
  raw: string;
  isQr: boolean;
  warehouseCode: string | null;
  locationCode: string;
}

/**
 * Parses `LOC:{warehouseCode}:{locationCode}` QR payloads or plain location/barcode strings.
 */
export function parseLocationScan(rawValue: string): ParsedLocationScan | null {
  const raw = rawValue.trim();
  if (!raw) return null;

  if (raw.toUpperCase().startsWith('LOC:')) {
    const parts = raw.split(':');
    const whPart = parts[1]?.trim() ?? '';
    const locPart = parts.slice(2).join(':').trim();
    if (parts.length >= 3 && whPart && locPart) {
      return {
        raw,
        isQr: true,
        warehouseCode: whPart.toUpperCase(),
        locationCode: locPart.toUpperCase(),
      };
    }
  }

  return {
    raw,
    isQr: false,
    warehouseCode: null,
    locationCode: raw,
  };
}

/**
 * Resolves a scanned location QR or barcode/code against WH-01 locations for a warehouse.
 */
export async function resolveWarehouseLocationScan(
  warehouseId: string,
  rawScan: string,
): Promise<Location> {
  const parsed = parseLocationScan(rawScan);
  if (!parsed) {
    throw new Error('Scan or enter a location code.');
  }

  if (parsed.isQr && parsed.warehouseCode) {
    const { items: warehouses } = await listWarehouses(parsed.warehouseCode);
    const matchingWh = warehouses.find(
      (w) => w.id === warehouseId && w.code.toUpperCase() === parsed.warehouseCode,
    );
    if (!matchingWh) {
      throw new Error(
        `Scanned QR warehouse "${parsed.warehouseCode}" does not match active task warehouse.`,
      );
    }
  }

  const { items } = await listWarehouseLocations(warehouseId, parsed.locationCode);
  const needle = parsed.locationCode.toLowerCase();
  const exact = items.find(
    (loc) =>
      loc.locationCode.toLowerCase() === needle ||
      loc.barcodeValue.toLowerCase() === needle ||
      loc.qrPayload.toLowerCase() === parsed.raw.toLowerCase(),
  );

  if (!exact) {
    throw new Error(`Location "${parsed.locationCode}" not found in this warehouse.`);
  }
  if (exact.status !== 'active') {
    throw new Error(`Location "${exact.locationCode}" is ${exact.status}, not active.`);
  }

  return exact;
}

export function createIdempotencyKey(prefix: string): string {
  const randomPart =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${randomPart}`;
}

export interface ParsedGs1Barcode {
  raw: string;
  isGs1: boolean;
  primaryCode: string;
  gtin?: string;
  sscc?: string;
  batchNumber?: string;
  expiryDate?: string;
  serialNumber?: string;
  count?: number;
  ais: Record<string, string>;
}

function normalizeGs1Expiry(yymmdd: string): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = Number(yymmdd.slice(2, 4));
  const dd = Number(yymmdd.slice(4, 6));
  if (mm < 1 || mm > 12 || dd > 31) return undefined;
  const year = 2000 + yy;
  // GS1 allows DD=00 to mean last day of the month
  const day = dd === 0 ? new Date(Date.UTC(year, mm, 0)).getUTCDate() : dd;
  return `${year}-${String(mm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Parses GS1-128 / GS1 DataMatrix (parenthesized or FNC1 `\x1D`-delimited) payloads,
 * stripping AIM symbology prefixes (`]C1`, `]d2`, `]Q3`, `]E0`), or returns plain barcode fallback.
 */
export function parseGs1Barcode(rawValue: string): ParsedGs1Barcode {
  const raw = rawValue.trim();
  const stripped = raw.replace(/^\](C1|d2|Q3|E0)/, '');
  const ais: Record<string, string> = {};

  if (!stripped) {
    return { raw, isGs1: false, primaryCode: '', ais };
  }

  // 1. Parenthesized GS1 human-readable format: (01)...(17)...(10)...(21)...
  if (stripped.startsWith('(')) {
    const tokenRegex = /\((\d{2,4})\)([^(]+)/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(stripped)) !== null) {
      const ai = match[1]!;
      const val = match[2]!.replace(/\x1D/g, '').trim();
      if (val) ais[ai] = val;
    }
  } else if (/^(00\d{18}|01\d{14})/.test(stripped)) {
    // 2. Raw FNC1 GS1-128 / DataMatrix stream
    const FNC1 = '\x1D';
    let pos = 0;
    while (pos < stripped.length) {
      if (stripped[pos] === FNC1) {
        pos += 1;
        continue;
      }
      const ai2 = stripped.slice(pos, pos + 2);
      if (ai2 === '00' && /^\d{18}/.test(stripped.slice(pos + 2, pos + 20))) {
        ais['00'] = stripped.slice(pos + 2, pos + 20);
        pos += 20;
      } else if (ai2 === '01' && /^\d{14}/.test(stripped.slice(pos + 2, pos + 16))) {
        ais['01'] = stripped.slice(pos + 2, pos + 16);
        pos += 16;
      } else if (ai2 === '17' && /^\d{6}/.test(stripped.slice(pos + 2, pos + 8))) {
        ais['17'] = stripped.slice(pos + 2, pos + 8);
        pos += 8;
      } else if (ai2 === '10' || ai2 === '21' || ai2 === '37') {
        pos += 2;
        const nextFnc1 = stripped.indexOf(FNC1, pos);
        const end = nextFnc1 === -1 ? stripped.length : nextFnc1;
        ais[ai2] = stripped.slice(pos, end);
        pos = nextFnc1 === -1 ? stripped.length : nextFnc1 + 1;
      } else {
        break;
      }
    }
  }

  const isGs1 = Object.keys(ais).length > 0;
  if (!isGs1) {
    return {
      raw,
      isGs1: false,
      primaryCode: stripped,
      ais,
    };
  }

  const expiryDate = ais['17'] ? normalizeGs1Expiry(ais['17']) : undefined;
  const countNum = ais['37'] && /^\d+$/.test(ais['37']) ? Number(ais['37']) : undefined;
  const primaryCode = ais['01'] ?? ais['00'] ?? stripped;

  return {
    raw,
    isGs1: true,
    primaryCode,
    ...(ais['01'] ? { gtin: ais['01'] } : {}),
    ...(ais['00'] ? { sscc: ais['00'] } : {}),
    ...(ais['10'] ? { batchNumber: ais['10'] } : {}),
    ...(expiryDate ? { expiryDate } : {}),
    ...(ais['21'] ? { serialNumber: ais['21'] } : {}),
    ...(countNum !== undefined ? { count: countNum } : {}),
    ais,
  };
}
