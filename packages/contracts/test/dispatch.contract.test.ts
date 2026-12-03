import { describe, expect, it } from 'vitest';
import {
  ConfirmDispatchSchema,
  CreateDispatchLoadSchema,
  CreateShipmentSchema,
  VerifyShipmentPackageLpnSchema,
  WH11_EXECUTE_ROLES,
  WH11_MANAGE_ROLES,
  WH11_NAV_ROLES,
  WH11_READ_ROLES,
} from '../src/index.js';

describe('WH-11 Dispatch Contracts', () => {
  it('validates CreateShipmentSchema with nullable consignee and carrier metadata', () => {
    const parsed = CreateShipmentSchema.parse({
      orderId: '11111111-1111-4111-8111-111111111111',
      consigneeName: 'Acme Receiver',
      carrierName: 'BlueDart',
    });
    expect(parsed.consigneeName).toBe('Acme Receiver');
    expect(parsed.carrierName).toBe('BlueDart');
  });

  it('validates VerifyShipmentPackageLpnSchema and ConfirmDispatchSchema', () => {
    const verify = VerifyShipmentPackageLpnSchema.parse({
      packageId: '22222222-2222-4222-8222-222222222222',
      lpnCode: 'LPN-20261127-ABCD1234',
      version: 1,
    });
    expect(verify.lpnCode).toBe('LPN-20261127-ABCD1234');

    const confirm = ConfirmDispatchSchema.parse({
      idempotencyKey: 'disp-1',
      version: 2,
    });
    expect(confirm.idempotencyKey).toBe('disp-1');
  });

  it('rejects invalid CreateDispatchLoadSchema without warehouseId', () => {
    const res = CreateDispatchLoadSchema.safeParse({ carrierName: 'FedEx' });
    expect(res.success).toBe(false);
  });

  it('reuses picking_operator in WH11 role groups without adding dispatch_operator', () => {
    expect(WH11_READ_ROLES).toContain('picking_operator');
    expect(WH11_EXECUTE_ROLES).toContain('picking_operator');
    expect(WH11_NAV_ROLES).toContain('picking_operator');
    expect(WH11_MANAGE_ROLES).not.toContain('picking_operator');
    expect(WH11_EXECUTE_ROLES).not.toContain('receiving_operator');
  });
});
