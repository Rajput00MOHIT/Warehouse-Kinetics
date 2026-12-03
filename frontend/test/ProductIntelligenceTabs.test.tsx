// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { ToastProvider } from '@ops/ui';
import { ProductIntelligenceTabs } from '../src/features/products/ProductIntelligenceTabs.js';

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const PROD_ID = '11111111-1111-4111-8111-111111111111';

describe('Task #44 (Backlog 05): ProductIntelligenceTabs UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders packaging hierarchy levels and quality report', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        success: true,
        data: {
          productId: PROD_ID,
          skuCode: 'SKU-PI-1',
          name: 'Intel Widget',
          status: 'active',
          attributes: {
            brand: 'Apex',
            productType: 'standard',
            parentProductId: null,
            variantAttributes: {},
            externalIdentifiers: {},
            netWeightKg: null,
            grossWeightKg: null,
            crushResistanceKg: null,
            isNestable: false,
            isHeavy: false,
            isOversized: false,
            keepUpright: true,
            doNotStack: false,
            maxStackLayers: null,
            isLiquid: false,
            isLeakSensitive: false,
            isTemperatureSensitive: false,
            isMoistureSensitive: false,
            isLightSensitive: false,
            isHighValue: false,
            isRestrictedHandling: false,
            storageTempMinC: null,
            storageTempMaxC: null,
            humidityMinPct: null,
            humidityMaxPct: null,
            isFoodGrade: false,
            requiresSecureStorage: false,
            segregationGroup: null,
          },
          packagingLevels: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              productId: PROD_ID,
              clientId: '33333333-3333-4333-8333-333333333333',
              packagingLevel: 'case',
              parentPackagingId: null,
              childQty: 12,
              totalBaseQty: 12,
              tiPerLayer: 10,
              hiLayers: 4,
              lengthCm: null,
              widthCm: null,
              heightCm: null,
              weightKg: null,
              packagingMaterial: 'corrugated',
              barcodeValue: 'CASE-001',
              isStackable: true,
              keepUpright: false,
              status: 'active',
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          qualityReport: {
            productId: PROD_ID,
            skuCode: 'SKU-PI-1',
            completenessScore: 70,
            blockingCount: 0,
            warningCount: 2,
            informationalCount: 0,
            canActivate: true,
            canCartonize3D: false,
            issues: [
              {
                code: 'MISSING_DIMENSIONS',
                severity: 'warning',
                field: 'dimensions',
                message: 'Product dimensions are incomplete.',
                expectedCorrection: 'Provide lengthCm, widthCm, heightCm.',
                blocksWorkflows: ['cartonization_3d'],
              },
            ],
          },
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <ProductIntelligenceTabs
          productId={PROD_ID}
          canWrite={true}
          activeTab="packaging-hierarchy"
        />
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Multi-Tier Packaging Hierarchy')).toBeTruthy();
      expect(screen.getByText(/12 child/)).toBeTruthy();
      expect(screen.getByText(/10 × 4/)).toBeTruthy();
    });
  });
});
