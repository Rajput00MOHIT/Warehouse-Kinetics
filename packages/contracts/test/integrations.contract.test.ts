import { describe, expect, it } from 'vitest';
import {
  CreateConnectorSchema,
  WH15_MANAGE_ROLES,
  WH15_READ_ROLES,
} from '../src/wh15/integrations.contract.js';

describe('WH-15 Integration Contracts & RBAC', () => {
  it('enforces OQ-WH15-09 canonical role reuse', () => {
    expect(WH15_MANAGE_ROLES).toEqual(['warehouse_admin']);
    expect(WH15_READ_ROLES).toEqual(['warehouse_admin', 'warehouse_owner', 'warehouse_manager']);
  });

  it('validates connector creation requirements for endpointUrl and auth secrets', () => {
    const missingEndpoint = CreateConnectorSchema.safeParse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      connectorCode: 'ERP-1',
      name: 'ERP Outbound',
      connectorType: 'outbound_webhook',
      authMode: 'hmac_sha256',
      signingSecret: 'super-secret-signing-key-1234',
    });
    expect(missingEndpoint.success).toBe(false);

    const valid = CreateConnectorSchema.safeParse({
      warehouseId: '11111111-1111-4111-8111-111111111111',
      connectorCode: 'ERP-1',
      name: 'ERP Bidirectional',
      connectorType: 'bidirectional',
      authMode: 'hmac_and_api_key',
      endpointUrl: 'https://erp.example.com/webhooks',
      signingSecret: 'super-secret-signing-key-1234',
      apiKey: 'api-key-token-1234567890',
    });
    expect(valid.success).toBe(true);
  });
});
