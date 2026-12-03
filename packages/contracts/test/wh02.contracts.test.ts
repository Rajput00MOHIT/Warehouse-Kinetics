import { describe, expect, it } from 'vitest';
import {
  CreateClientContractSchema,
  CreateClientSchema,
  WH02_APPROVE_ROLES,
} from '../src/index.js';

describe('@ops/contracts WH-02', () => {
  it('validates India GSTIN format only when taxIdType is IN_GSTIN', () => {
    expect(() =>
      CreateClientSchema.parse({
        code: 'acme-in',
        legalName: 'ACME India Pvt Ltd',
        displayName: 'ACME India',
        taxCountry: 'IN',
        taxIdType: 'IN_GSTIN',
        taxIdentifier: 'INVALID-GST',
        billingEmail: 'billing@acme.in',
        billingAddress: 'Bengaluru, Karnataka',
      }),
    ).toThrow();

    const validGst = CreateClientSchema.parse({
      code: 'acme-in',
      legalName: 'ACME India Pvt Ltd',
      displayName: 'ACME India',
      taxCountry: 'IN',
      taxIdType: 'IN_GSTIN',
      taxIdentifier: '27AAAPA1234A1Z5',
      billingEmail: 'billing@acme.in',
      billingAddress: 'Bengaluru, Karnataka',
    });
    expect(validGst.code).toBe('ACME-IN');
    expect(validGst.currency).toBe('INR');

    const nonGst = CreateClientSchema.parse({
      code: 'acme-us',
      legalName: 'ACME US Inc',
      displayName: 'ACME US',
      taxCountry: 'US',
      taxIdType: 'EIN',
      taxIdentifier: '12-3456789',
      billingEmail: 'ap@acme.com',
      billingAddress: 'Austin, TX',
      currency: 'USD',
    });
    expect(nonGst.currency).toBe('USD');
  });

  it('rejects contract expiryDate earlier than effectiveDate', () => {
    expect(() =>
      CreateClientContractSchema.parse({
        warehouseId: '11111111-1111-4111-8111-111111111111',
        contractNumber: 'CNT-001',
        effectiveDate: '2026-12-01',
        expiryDate: '2026-11-01',
      }),
    ).toThrow();
  });

  it('exposes canonical WH02_APPROVE_ROLES', () => {
    expect(WH02_APPROVE_ROLES).toEqual(['finance_manager', 'warehouse_owner']);
  });
});
