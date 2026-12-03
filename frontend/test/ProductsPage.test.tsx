// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ProductsListPage } from '../src/features/products/ProductsListPage.js';
import { ProductDetailPage } from '../src/features/products/ProductDetailPage.js';

let mockRoles: string[] = ['inventory_controller'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'inv@ops.local',
      fullName: 'Inventory Controller',
      roles: mockRoles,
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    },
    errorMessage: null,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly string[]) => mockRoles.some((r) => allowed.includes(r)),
    canAccessWarehouse: () => true,
  }),
}));

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const sampleClient = {
  id: '11111111-1111-4111-8111-111111111111',
  code: 'ACME-IN',
  legalName: 'ACME India Pvt Ltd',
  displayName: 'ACME India',
  status: 'active',
  taxCountry: 'IN',
  taxIdType: 'IN_GSTIN',
  taxIdentifier: '27AAAPA1234A1Z5',
  billingEmail: 'billing@acme.in',
  billingAddress: 'Bengaluru',
  currency: 'INR',
  createdAt: '2026-11-25T05:30:00.000Z',
  updatedAt: '2026-11-25T05:30:00.000Z',
};

const sampleProduct = {
  id: '22222222-2222-4222-8222-222222222222',
  clientId: sampleClient.id,
  clientCode: 'ACME-IN',
  clientName: 'ACME India',
  skuCode: 'TEA-100',
  clientSku: 'ERP-TEA-100',
  name: 'Organic Green Tea 100g',
  description: 'Packaged tea tin',
  category: 'Beverages',
  baseUom: 'unit',
  status: 'active',
  environmentType: 'ambient',
  hazardClass: 'fragile',
  pickingRule: 'FEFO',
  trackBatch: true,
  trackSerial: false,
  trackExpiry: true,
  shelfLifeDays: 365,
  minRemainingShelfLifeDays: 60,
  weightKg: 0.15,
  lengthCm: 10,
  widthCm: 8,
  heightCm: 5,
  discontinuationReason: null,
  primaryBarcode: '8901234567890',
  createdAt: '2026-11-25T05:30:00.000Z',
  updatedAt: '2026-11-25T05:30:00.000Z',
};

describe('Products Workspace (Catalog, Detail, CSV Import)', () => {
  afterEach(() => {
    cleanup();
    mockRoles = ['inventory_controller'];
    vi.unstubAllGlobals();
  });

  it('renders product catalog, filters, handles error/retry, and hides write actions for viewer', async () => {
    let failOnce = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/clients')) {
        return jsonResponse({
          success: true,
          data: {
            items: [sampleClient],
            pagination: {
              page: 1,
              pageSize: 100,
              totalItems: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }
      if (url.includes('/api/v1/products')) {
        if (failOnce) {
          failOnce = false;
          return jsonResponse(
            { success: false, error: { code: 'INTERNAL_ERROR', message: 'Temporary error' } },
            500,
          );
        }
        return jsonResponse({
          success: true,
          data: {
            items: [sampleProduct],
            pagination: {
              page: 1,
              pageSize: 25,
              totalItems: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/products']}>
          <Routes>
            <Route path="/products" element={<ProductsListPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Temporary error')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByText('TEA-100')).toBeTruthy();
      expect(screen.getByText('Organic Green Tea 100g')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Create Product' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Import CSV' })).toBeTruthy();
    });

    // Search triggers API query
    fireEvent.change(screen.getByPlaceholderText('Search SKU, name, or barcode...'), {
      target: { value: 'TEA' },
    });
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('search=TEA'))).toBe(true);
    });

    // Viewer role hides Create Product and Import CSV
    cleanup();
    mockRoles = ['viewer'];
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/products']}>
          <Routes>
            <Route path="/products" element={<ProductsListPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('TEA-100')).toBeTruthy();
    });
    expect(screen.queryByRole('button', { name: 'Create Product' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Import CSV' })).toBeNull();
  });

  it('validates product creation form and surfaces API 409 conflicts', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/clients')) {
        return jsonResponse({
          success: true,
          data: {
            items: [sampleClient],
            pagination: {
              page: 1,
              pageSize: 100,
              totalItems: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }
      if (url.endsWith('/api/v1/products') && init?.method === 'POST') {
        return jsonResponse(
          {
            success: false,
            error: {
              code: 'CONFLICT',
              message: 'A product with this SKU code already exists for this client.',
            },
          },
          409,
        );
      }
      return jsonResponse({
        success: true,
        data: {
          items: [],
          pagination: {
            page: 1,
            pageSize: 25,
            totalItems: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/products']}>
          <Routes>
            <Route path="/products" element={<ProductsListPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create Product' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Product' }));

    // Submit empty form -> Zod client-side validation error
    fireEvent.click(screen.getAllByRole('button', { name: 'Create Product' })[1]!);
    await waitFor(() => {
      expect(screen.getByText('Validation error')).toBeTruthy();
    });

    // Fill valid fields and trigger 409 conflict
    fireEvent.change(screen.getByLabelText(/Client\s*\*/i), {
      target: { value: sampleClient.id },
    });
    fireEvent.change(screen.getByLabelText(/SKU Code/i), { target: { value: 'TEA-100' } });
    fireEvent.change(screen.getByLabelText(/Product Name/i), {
      target: { value: 'Duplicate Tea' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Create Product' })[1]!);

    await waitFor(() => {
      expect(
        screen.getByText('A product with this SKU code already exists for this client.'),
      ).toBeTruthy();
    });
  });

  it('renders ProductDetailPage tabs, UOM/barcode mutations, and lifecycle transition', async () => {
    const detailData = {
      ...sampleProduct,
      uoms: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          productId: sampleProduct.id,
          uomCode: 'unit',
          baseQuantityMultiplier: 1,
          weightKg: 0.15,
          lengthCm: 10,
          widthCm: 8,
          heightCm: 5,
          isBase: true,
          createdAt: '2026-11-25T05:30:00.000Z',
          updatedAt: '2026-11-25T05:30:00.000Z',
        },
      ],
      barcodes: [
        {
          id: '44444444-4444-4444-8444-444444444444',
          productId: sampleProduct.id,
          clientId: sampleClient.id,
          uomCode: 'unit',
          barcodeValue: '8901234567890',
          barcodeType: 'EAN13',
          isPrimary: true,
          createdAt: '2026-11-25T05:30:00.000Z',
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/audit-logs')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: '55555555-5555-4555-8555-555555555555',
                entityType: 'product',
                entityId: sampleProduct.id,
                warehouseId: null,
                action: 'create',
                actorId: 'test-admin',
                actorRole: 'inventory_controller',
                sourceSystem: 'web_api',
                requestId: 'req-1',
                previousValue: null,
                newValue: {},
                reason: null,
                createdAt: '2026-11-25T05:30:00.000Z',
              },
            ],
            pagination: {
              page: 1,
              pageSize: 25,
              totalItems: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }
      if (url.endsWith(`/api/v1/products/${sampleProduct.id}/uoms`) && init?.method === 'POST') {
        return jsonResponse({ success: true, data: { id: 'uom-new' } }, 201);
      }
      if (url.endsWith(`/api/v1/products/${sampleProduct.id}/status`) && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: { ...sampleProduct, status: 'discontinued' },
        });
      }
      return jsonResponse({ success: true, data: detailData });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/products/${sampleProduct.id}`]}>
          <Routes>
            <Route path="/products/:productId" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /TEA-100 — Organic Green Tea 100g/i })).toBeTruthy();
    });

    // Switch to Packaging & UOMs tab and add a carton UOM
    fireEvent.click(screen.getByRole('tab', { name: /Packaging & UOMs/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Add Packaging UOM' }));
    fireEvent.change(screen.getByLabelText(/Quantity per Package/i), { target: { value: '24' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add UOM' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/uoms'))).toBe(true);
    });

    // Discontinue product with reason
    fireEvent.click(screen.getByRole('button', { name: 'Discontinue' }));
    fireEvent.change(screen.getByLabelText(/Reason/i), {
      target: { value: 'Replaced by new SKU' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Transition' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/status'))).toBe(true);
    });
  });

  it('handles CSV preview errors, cross-client warnings, commit eligibility, and catalog refresh', async () => {
    let previewCallCount = 0;
    let productListCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/clients')) {
        return jsonResponse({
          success: true,
          data: {
            items: [sampleClient],
            pagination: {
              page: 1,
              pageSize: 100,
              totalItems: 1,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }
      if (url.endsWith('/api/v1/products/import/preview') && init?.method === 'POST') {
        previewCallCount += 1;
        if (previewCallCount === 1) {
          return jsonResponse({
            success: true,
            data: {
              previewHash: 'a'.repeat(64),
              eligibleForCommit: false,
              totalRows: 1,
              validRows: 0,
              invalidRows: 1,
              warningCount: 0,
              productCount: 0,
              rows: [],
              errors: [
                {
                  rowNumber: 1,
                  skuCode: 'BAD-1',
                  field: 'pickingRule',
                  code: 'VALIDATION_ERROR',
                  message: 'FEFO picking rule requires trackExpiry to be enabled.',
                },
              ],
              warnings: [],
            },
          });
        }
        return jsonResponse({
          success: true,
          data: {
            previewHash: 'b'.repeat(64),
            eligibleForCommit: true,
            totalRows: 1,
            validRows: 1,
            invalidRows: 0,
            warningCount: 1,
            productCount: 1,
            rows: [],
            errors: [],
            warnings: [
              {
                rowNumber: 1,
                skuCode: 'NEW-1',
                field: 'barcodeValue',
                code: 'CROSS_CLIENT_BARCODE_MATCH',
                message: 'Barcode also appears on other client(s): CLIENT-B.',
              },
            ],
          },
        });
      }
      if (url.endsWith('/api/v1/products/import/commit') && init?.method === 'POST') {
        return jsonResponse(
          {
            success: true,
            data: {
              importRef: 'b'.repeat(64),
              productsCreated: 1,
              uomsCreated: 1,
              barcodesCreated: 1,
              warningCount: 1,
              productIds: [sampleProduct.id],
            },
          },
          201,
        );
      }
      if (url.includes('/api/v1/products')) {
        productListCalls += 1;
        return jsonResponse({
          success: true,
          data: {
            items: [],
            pagination: {
              page: 1,
              pageSize: 25,
              totalItems: 0,
              totalPages: 1,
              hasNextPage: false,
              hasPreviousPage: false,
            },
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/products']}>
          <Routes>
            <Route path="/products" element={<ProductsListPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Import CSV' })).toBeTruthy();
    });
    const initialListCalls = productListCalls;

    fireEvent.click(screen.getByRole('button', { name: 'Import CSV' }));

    const fileInput = screen.getByLabelText(/CSV File/i) as HTMLInputElement;
    const csvFile = new File(['skuCode,name\nNEW-1,New Item'], 'catalog.csv', { type: 'text/csv' });
    Object.defineProperty(csvFile, 'text', {
      value: async () => 'skuCode,name\nNEW-1,New Item',
    });
    fireEvent.change(fileInput, { target: { files: [csvFile] } });

    await waitFor(() => {
      expect(screen.getByText('catalog.csv')).toBeTruthy();
    });

    // First preview: invalid -> Commit Import remains disabled
    fireEvent.click(screen.getByRole('button', { name: 'Preview Import' }));
    await waitFor(() => {
      expect(screen.getByText(/FEFO picking rule requires trackExpiry/i)).toBeTruthy();
    });
    expect((screen.getByRole('button', { name: 'Commit Import' }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    // Second preview: valid with cross-client warning -> Commit Import enabled -> Commit refreshes catalog
    fireEvent.click(screen.getByRole('button', { name: 'Preview Import' }));
    await waitFor(() => {
      expect(screen.getByText(/Barcode also appears on other client\(s\): CLIENT-B/i)).toBeTruthy();
    });
    const commitBtn = screen.getByRole('button', { name: 'Commit Import' }) as HTMLButtonElement;
    expect(commitBtn.disabled).toBe(false);
    fireEvent.click(commitBtn);

    await waitFor(() => {
      expect(screen.getByText('Import Committed')).toBeTruthy();
      expect(productListCalls).toBeGreaterThan(initialListCalls);
    });
  });

  it('renders ProductDetailPage Media & Documents tab, manages image gallery, sets primary image, and attaches documents', async () => {
    const sampleMediaItem = {
      id: '66666666-6666-4666-8666-666666666666',
      productId: sampleProduct.id,
      clientId: sampleClient.id,
      mediaType: 'image',
      url: 'https://cdn.example.com/tea-pack.jpg',
      fileName: 'tea-pack.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 524288,
      displayOrder: 0,
      isPrimary: true,
      caption: 'Front Pack Photo',
      createdAt: '2026-11-25T05:30:00.000Z',
      updatedAt: '2026-11-25T05:30:00.000Z',
    };

    const sampleDocItem = {
      id: '77777777-7777-4777-8777-777777777777',
      productId: sampleProduct.id,
      clientId: sampleClient.id,
      mediaType: 'document',
      url: 'https://cdn.example.com/tea-spec.pdf',
      fileName: 'tea-spec.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 1048576,
      displayOrder: 1,
      isPrimary: false,
      caption: 'Tea Specifications SDS',
      createdAt: '2026-11-25T05:30:00.000Z',
      updatedAt: '2026-11-25T05:30:00.000Z',
    };

    const detailWithMedia = {
      ...sampleProduct,
      primaryImageUrl: sampleMediaItem.url,
      uoms: [],
      barcodes: [],
      media: [sampleMediaItem, sampleDocItem],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/audit-logs')) {
        return jsonResponse({
          success: true,
          data: { items: [], pagination: { page: 1, pageSize: 25, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false } },
        });
      }
      if (url.endsWith(`/api/v1/products/${sampleProduct.id}/media`) && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: {
            id: '88888888-8888-4888-8888-888888888888',
            productId: sampleProduct.id,
            clientId: sampleClient.id,
            mediaType: 'image',
            url: 'https://cdn.example.com/new.png',
            fileName: 'new.png',
            mimeType: 'image/png',
            displayOrder: 2,
            isPrimary: false,
          },
        });
      }
      return jsonResponse({ success: true, data: detailWithMedia });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/products/${sampleProduct.id}`]}>
          <Routes>
            <Route path="/products/:productId" element={<ProductDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    // Verify overview tab displays primary image preview
    await waitFor(() => {
      expect(screen.getByText('Product Visual & Primary Image')).toBeTruthy();
      expect(screen.getByText('Primary Product Image Configured')).toBeTruthy();
    });

    // Switch to Media & Documents tab
    const mediaTab = screen.getByRole('tab', { name: /Media & Documents \(2\)/i });
    expect(mediaTab).toBeTruthy();
    fireEvent.click(mediaTab);

    // Verify images and documents are rendered
    await waitFor(() => {
      expect(screen.getByText('tea-pack.jpg')).toBeTruthy();
      expect(screen.getByText('Front Pack Photo')).toBeTruthy();
      expect(screen.getByText('tea-spec.pdf')).toBeTruthy();
      expect(screen.getByText('Tea Specifications SDS')).toBeTruthy();
    });

    // Open Add Media drawer
    const addMediaBtn = screen.getByRole('button', { name: 'Add Media Asset' });
    fireEvent.click(addMediaBtn);

    // Drawer is open
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Add Media Asset' })).toBeTruthy();
      expect(screen.getByLabelText(/Direct URL \/ CDN Link/i)).toBeTruthy();
    });

    // Switch to Direct URL mode
    fireEvent.click(screen.getByLabelText(/Direct URL \/ CDN Link/i));
    fireEvent.change(screen.getByLabelText(/Asset URL/i), { target: { value: 'https://cdn.example.com/new.png' } });
    fireEvent.change(screen.getByLabelText(/File Name/i), { target: { value: 'new.png' } });
    fireEvent.change(screen.getByLabelText(/MIME Type/i), { target: { value: 'image/png' } });

    // Submit media form
    fireEvent.click(screen.getByRole('button', { name: 'Save Asset' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith(`/media`))).toBe(true);
    });
  });
});
