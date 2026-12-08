import { describe, expect, it } from 'vitest';
import type { Location } from '@ops/contracts';
import {
  filterValidParentLocations,
  getMissingParentMessage,
  getPermittedParentInfo,
  suggestLocationCode,
  validateCreateLocationInput,
} from './locationHierarchyHelpers.js';

function makeLoc(overrides: Partial<Location>): Location {
  return {
    id: overrides.id ?? '00000000-0000-0000-0000-000000000001',
    warehouseId: '00000000-0000-0000-0000-000000000010',
    zoneId: overrides.zoneId ?? 'zone-1',
    parentLocationId: overrides.parentLocationId ?? null,
    locationCode: overrides.locationCode ?? 'A01',
    barcodeValue: overrides.locationCode ?? 'A01',
    qrPayload: `LOC:WH1:${overrides.locationCode ?? 'A01'}`,
    levelType: overrides.levelType ?? 'aisle',
    locationType: overrides.locationType ?? 'storage',
    isLeafStorable: overrides.isLeafStorable ?? false,
    isPutawayEligible: false,
    isPickingEligible: false,
    isReplenishmentEligible: false,
    isReceivingEligible: false,
    isDispatchEligible: false,
    capacityEnforcement: 'advisory',
    maxWeight: null,
    weightUnit: null,
    maxVolume: null,
    volumeUnit: null,
    maxUnits: null,
    unitOfMeasure: null,
    lengthVal: null,
    widthVal: null,
    heightVal: null,
    dimensionUnit: null,
    clientAllocationOverride: 'inherit',
    overrideClientId: null,
    effectiveClientMode: 'shared',
    effectiveClientId: null,
    status: 'active',
    blockReason: null,
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}

describe('locationHierarchyHelpers', () => {
  const zoneArea = makeLoc({ id: 'za-1', locationCode: 'ZA01', levelType: 'zone_area' });
  const aisle = makeLoc({ id: 'a-1', locationCode: 'A01', levelType: 'aisle' });
  const rack = makeLoc({ id: 'r-1', locationCode: 'A01-R01', levelType: 'rack', parentLocationId: 'a-1' });
  const shelf = makeLoc({ id: 's-1', locationCode: 'A01-R01-S01', levelType: 'shelf', parentLocationId: 'r-1' });
  const bin = makeLoc({ id: 'b-1', locationCode: 'A01-R01-S01-B01', levelType: 'bin', parentLocationId: 's-1', isLeafStorable: true });
  const otherZoneAisle = makeLoc({ id: 'a-2', zoneId: 'zone-2', locationCode: 'Z2-A01', levelType: 'aisle' });

  const all = [zoneArea, aisle, rack, shelf, bin, otherZoneAisle];

  it('filters parent dropdown strictly by PERMITTED_PARENT_LEVELS and zone boundary', () => {
    expect(getPermittedParentInfo('aisle').allowsRoot).toBe(true);
    expect(filterValidParentLocations(all, 'zone-1', 'aisle')).toEqual([]);

    expect(getPermittedParentInfo('rack').allowsRoot).toBe(false);
    expect(filterValidParentLocations(all, 'zone-1', 'rack').map((l) => l.id)).toEqual(['a-1']);

    expect(getPermittedParentInfo('shelf').allowsRoot).toBe(false);
    expect(filterValidParentLocations(all, 'zone-1', 'shelf').map((l) => l.id)).toEqual(['r-1']);

    expect(getPermittedParentInfo('bin').allowsRoot).toBe(false);
    expect(filterValidParentLocations(all, 'zone-1', 'bin').map((l) => l.id)).toEqual(['s-1']);

    expect(getPermittedParentInfo('floor_bay').allowsRoot).toBe(true);
    expect(filterValidParentLocations(all, 'zone-1', 'floor_bay').map((l) => l.id)).toEqual(['za-1']);

    expect(getMissingParentMessage('bin')).toBe('Create a Shelf first to add a Bin.');
    expect(getMissingParentMessage('floor_bay')).toBeNull();
  });

  it('generates unique hierarchical location codes from selected parent', () => {
    expect(suggestLocationCode('aisle', undefined, all)).toBe('A02');
    expect(suggestLocationCode('rack', aisle, all)).toBe('A01-R02');
    expect(suggestLocationCode('shelf', rack, all)).toBe('A01-R01-S02');
    expect(suggestLocationCode('bin', shelf, all)).toBe('A01-R01-S01-B02');
  });

  it('validates parent requirement, parent code prefix, and capacity fields consistently', () => {
    expect(
      validateCreateLocationInput({
        zoneId: 'zone-1',
        levelType: 'bin',
        parentLocationId: '',
        parentLocation: undefined,
        locationCode: 'B01',
        maxWeight: '',
        maxUnits: '',
      }),
    ).toContain('requires a parent location');

    expect(
      validateCreateLocationInput({
        zoneId: 'zone-1',
        levelType: 'bin',
        parentLocationId: 's-1',
        parentLocation: shelf,
        locationCode: 'BAD-CODE',
        maxWeight: '',
        maxUnits: '',
      }),
    ).toContain('must start with parent code');

    expect(
      validateCreateLocationInput({
        zoneId: 'zone-1',
        levelType: 'bin',
        parentLocationId: 's-1',
        parentLocation: shelf,
        locationCode: 'A01-R01-S01-B02',
        maxWeight: '0',
        maxUnits: '',
      }),
    ).toContain('Max Weight');

    expect(
      validateCreateLocationInput({
        zoneId: 'zone-1',
        levelType: 'bin',
        parentLocationId: 's-1',
        parentLocation: shelf,
        locationCode: 'A01-R01-S01-B02',
        maxWeight: '50',
        maxUnits: '2.5',
      }),
    ).toContain('Max Cartons');

    expect(
      validateCreateLocationInput({
        zoneId: 'zone-1',
        levelType: 'bin',
        parentLocationId: 's-1',
        parentLocation: shelf,
        locationCode: 'A01-R01-S01-B02',
        maxWeight: '50',
        maxUnits: '10',
      }),
    ).toBeNull();
  });
});
