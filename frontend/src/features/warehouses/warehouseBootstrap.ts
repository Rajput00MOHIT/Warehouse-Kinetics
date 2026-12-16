import type { Location, LocationLevelType, LocationType, Zone } from '@ops/contracts';
import { createLocation, createZone, listLocations, listZones } from '../../services/wh01Client.js';

export const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
];

export function getDefaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export function getTimezoneOptions(): Array<{ value: string; label: string }> {
  const local = getDefaultTimezone();
  const unique = Array.from(new Set([local, ...COMMON_TIMEZONES]));
  return unique.map((tz) => ({
    value: tz,
    label: tz === local ? `${tz} (Detected)` : tz,
  }));
}

interface StarterLocationSpec {
  locationCode: string;
  zoneCode: string;
  levelType: LocationLevelType;
  locationType: LocationType;
  isPutawayEligible?: boolean;
  isPickingEligible?: boolean;
  isReceivingEligible?: boolean;
  isDispatchEligible?: boolean;
}

const STARTER_ZONES = [
  { code: 'AMBIENT', name: 'Main Ambient Storage', environmentType: 'ambient' as const },
  { code: 'STAGING', name: 'Inbound & Dispatch Staging', environmentType: 'ambient' as const },
  { code: 'QUARANTINE', name: 'Quarantine & QC Hold', environmentType: 'ambient' as const },
];

const STARTER_LOCATIONS: StarterLocationSpec[] = [
  { locationCode: 'DOCK-01', zoneCode: 'STAGING', levelType: 'dock', locationType: 'dock', isReceivingEligible: true, isDispatchEligible: true },
  { locationCode: 'RCV-01', zoneCode: 'STAGING', levelType: 'staging_bay', locationType: 'receiving', isReceivingEligible: true },
  { locationCode: 'STG-01', zoneCode: 'STAGING', levelType: 'staging_bay', locationType: 'staging', isReceivingEligible: true, isDispatchEligible: true },
  { locationCode: 'DSP-01', zoneCode: 'STAGING', levelType: 'staging_bay', locationType: 'dispatch', isDispatchEligible: true },
  { locationCode: 'QRN-01', zoneCode: 'QUARANTINE', levelType: 'zone_area', locationType: 'quarantine' },
  { locationCode: 'BAY-01', zoneCode: 'AMBIENT', levelType: 'floor_bay', locationType: 'storage', isPutawayEligible: true, isPickingEligible: true },
];

export async function autoBootstrapWarehouseLayout(
  warehouseId: string,
  knownZones?: Zone[],
  knownLocations?: Location[],
): Promise<{ zonesCreated: number; locationsCreated: number; warnings: string[] }> {
  const zones = knownZones ?? (await listZones(warehouseId)).items;
  const locs =
    knownLocations ?? (await listLocations(warehouseId, { page: 1, pageSize: 100 })).items;

  const zoneByCode = new Map<string, Zone>(zones.map((z) => [z.code.toUpperCase(), z]));
  let zonesCreated = 0;
  const warnings: string[] = [];

  for (const spec of STARTER_ZONES) {
    if (!zoneByCode.has(spec.code)) {
      try {
        const created = await createZone(warehouseId, {
          code: spec.code,
          name: spec.name,
          environmentType: spec.environmentType,
          hazardClass: 'non_hazardous',
          clientAllocationMode: 'shared',
        });
        zoneByCode.set(spec.code, created);
        zonesCreated += 1;
      } catch (err) {
        warnings.push(`${spec.code}: ${err instanceof Error ? err.message : 'Zone creation failed'}`);
      }
    }
  }

  const fallbackZone = zoneByCode.get('AMBIENT') ?? Array.from(zoneByCode.values())[0];
  const existingTypes = new Set(locs.map((l) => l.locationType));
  const existingCodes = new Set(locs.map((l) => l.locationCode.toUpperCase()));
  let locationsCreated = 0;

  for (const spec of STARTER_LOCATIONS) {
    if (existingTypes.has(spec.locationType) || existingCodes.has(spec.locationCode)) {
      continue;
    }
    const targetZone = zoneByCode.get(spec.zoneCode) ?? fallbackZone;
    if (!targetZone) continue;

    try {
      await createLocation(warehouseId, {
        zoneId: targetZone.id,
        locationCode: spec.locationCode,
        levelType: spec.levelType,
        locationType: spec.locationType,
        isPutawayEligible: spec.isPutawayEligible ?? false,
        isPickingEligible: spec.isPickingEligible ?? false,
        isReceivingEligible: spec.isReceivingEligible ?? false,
        isDispatchEligible: spec.isDispatchEligible ?? false,
        clientAllocationOverride: 'inherit',
      });
      existingTypes.add(spec.locationType);
      existingCodes.add(spec.locationCode);
      locationsCreated += 1;
    } catch (err) {
      warnings.push(`${spec.locationCode}: ${err instanceof Error ? err.message : 'Location creation failed'}`);
    }
  }

  return { zonesCreated, locationsCreated, warnings };
}
