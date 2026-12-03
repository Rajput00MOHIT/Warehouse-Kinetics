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
