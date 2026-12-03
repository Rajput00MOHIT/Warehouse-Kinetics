import { describe, expect, it } from 'vitest';
import {
  CreateLocationSchema,
  CreateWarehouseSchema,
  CreateZoneSchema,
  LocationCapacityInputSchema,
  UpdateLocationSchema,
} from '../src/index.js';

describe('@ops/contracts WH-01', () => {
  it('normalizes warehouse code to uppercase and applies India 3PL defaults', () => {
    const parsed = CreateWarehouseSchema.parse({
      code: 'wh-blr-01',
      name: 'Bengaluru Fulfilment Hub',
      addressLine1: 'Plot 42, Peenya Industrial Area',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560058',
    });
    expect(parsed.code).toBe('WH-BLR-01');
    expect(parsed.timezone).toBe('Asia/Kolkata');
    expect(parsed.country).toBe('IN');
    expect(parsed.warehouseType).toBe('3pl_multi_client');
  });

  it('requires defaultClientId when zone allocation mode is dedicated', () => {
    expect(() =>
      CreateZoneSchema.parse({
        code: 'Z01',
        name: 'Dedicated Zone',
        clientAllocationMode: 'dedicated',
      }),
    ).toThrow();

    const valid = CreateZoneSchema.parse({
      code: 'Z01',
      name: 'Dedicated Zone',
      clientAllocationMode: 'dedicated',
      defaultClientId: '11111111-1111-4111-8111-111111111111',
    });
    expect(valid.defaultClientId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('enforces unit and dimension completeness in LocationCapacityInputSchema', () => {
    expect(() =>
      LocationCapacityInputSchema.parse({
        capacityEnforcement: 'strict',
        maxWeight: 500,
      }),
    ).toThrow();

    expect(() =>
      LocationCapacityInputSchema.parse({
        capacityEnforcement: 'strict',
        lengthVal: 120,
        widthVal: 100,
      }),
    ).toThrow();

    const valid = LocationCapacityInputSchema.parse({
      capacityEnforcement: 'strict',
      maxWeight: 500,
      weightUnit: 'kg',
      lengthVal: 120,
      widthVal: 100,
      heightVal: 150,
      dimensionUnit: 'cm',
    });
    expect(valid.weightUnit).toBe('kg');
  });

  it('requires capacityChangeReason when updating capacity', () => {
    expect(() =>
      UpdateLocationSchema.parse({
        capacity: { capacityEnforcement: 'strict', maxUnits: 10, unitOfMeasure: 'pallet' },
      }),
    ).toThrow();
  });

  it('validates CreateLocationSchema defaults', () => {
    const loc = CreateLocationSchema.parse({
      zoneId: '11111111-1111-4111-8111-111111111111',
      locationCode: 'z01-a01-r01-s01-b01',
      levelType: 'bin',
    });
    expect(loc.locationCode).toBe('Z01-A01-R01-S01-B01');
    expect(loc.clientAllocationOverride).toBe('inherit');
  });
});
