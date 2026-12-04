// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { CameraScanner } from '../src/components/CameraScanner.js';
import { ScanInputBar } from '../src/components/ScanInputBar.js';
import { ScanMovementsPage } from '../src/features/movements/ScanMovementsPage.js';
import { ScanCycleCountPage } from '../src/features/cycle-counts/ScanCycleCountPage.js';

const mockAuthState = {
  status: 'authenticated' as const,
  user: {
    id: '00000000-0000-4000-8000-000000000010',
    email: 'admin@ops.local',
    fullName: 'Floor Supervisor',
    roles: ['warehouse_admin', 'inventory_controller', 'picking_operator'] as const,
    hasGlobalWarehouseAccess: false,
    warehouseIds: ['11111111-1111-4111-8111-111111111111'],
  },
  errorMessage: null,
  login: vi.fn(),
  logout: vi.fn(),
  refreshSession: vi.fn(),
  hasAnyRole: (allowed: readonly string[]) =>
    mockAuthState.user.roles.some((r) => allowed.includes(r)),
};

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => mockAuthState,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SCAN-F05 Camera Barcode Scanning', () => {
  it('displays unsupported state when mediaDevices is unavailable', async () => {
    // navigator.mediaDevices is undefined in default jsdom
    const onScan = vi.fn();
    const onClose = vi.fn();

    render(<CameraScanner onScan={onScan} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Camera Barcode Detection Unsupported')).toBeTruthy();
      expect(
        screen.getByText(/Camera access is not supported in this browser context|Camera access is not supported by your browser|Native barcode detection is not supported/i),
      ).toBeTruthy();
    });
  });

  it('displays permission denied state when getUserMedia throws NotAllowedError', async () => {
    const onScan = vi.fn();
    const onClose = vi.fn();

    // Mock BarcodeDetector
    const mockBarcodeDetector = vi.fn().mockImplementation(() => ({
      detect: vi.fn().mockResolvedValue([]),
    }));
    vi.stubGlobal('BarcodeDetector', mockBarcodeDetector);

    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    // Mock mediaDevices with NotAllowedError
    const notAllowedErr = new Error('Permission denied');
    notAllowedErr.name = 'NotAllowedError';
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue(notAllowedErr),
      },
    });

    render(<CameraScanner onScan={onScan} onClose={onClose} />);

    await waitFor(() => {
      expect(screen.getByText('Camera Permission Denied')).toBeTruthy();
      expect(screen.getByText(/Camera permission was denied/i)).toBeTruthy();
    });
  });

  it('decodes barcode from camera feed and triggers onScan callback', async () => {
    const onScan = vi.fn();
    const onClose = vi.fn();

    const mockTrack = { stop: vi.fn() };
    const mockStream = {
      getTracks: vi.fn().mockReturnValue([mockTrack]),
      getVideoTracks: vi.fn().mockReturnValue([mockTrack]),
    };
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    // Stub video play in jsdom
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
    HTMLMediaElement.prototype.pause = vi.fn();

    // Stub requestAnimationFrame in jsdom
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      return setTimeout(cb, 5) as unknown as number;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      clearTimeout(id);
    });

    // Mock BarcodeDetector to detect a barcode on first frame
    const mockBarcodeDetector = vi.fn().mockImplementation(() => ({
      detect: vi.fn().mockResolvedValue([{ rawValue: '8901234567890', format: 'ean_13' }]),
    }));
    vi.stubGlobal('BarcodeDetector', mockBarcodeDetector);

    // Mock mediaDevices
    vi.stubGlobal('navigator', {
      ...navigator,
      mediaDevices: {
        getUserMedia: vi.fn().mockResolvedValue(mockStream),
      },
      vibrate: vi.fn(),
    });

    render(<CameraScanner onScan={onScan} onClose={onClose} />);

    // Mock video element readystate and dimensions
    const video = await screen.findByLabelText('Camera live feed');
    Object.defineProperty(video, 'readyState', { value: 4, configurable: true });
    Object.defineProperty(video, 'videoWidth', { value: 640, configurable: true });
    Object.defineProperty(video, 'videoHeight', { value: 480, configurable: true });

    await waitFor(
      () => {
        expect(onScan).toHaveBeenCalledWith('8901234567890');
        expect(onClose).toHaveBeenCalled();
        expect(mockTrack.stop).toHaveBeenCalled();
      },
      { timeout: 3000 },
    );
  });

  it('preserves manual barcode entry fallback in ScanInputBar when camera is toggled', async () => {
    const onScan = vi.fn();
    render(
      <ScanInputBar
        id="camera-input-test"
        label="Scan or Enter"
        placeholder="Type or scan..."
        onScan={onScan}
      />,
    );

    // Manual input is visible by default
    const input = screen.getByLabelText('Scan or Enter') as HTMLInputElement;
    expect(input).toBeTruthy();

    // Toggle camera button exists
    const cameraBtn = screen.getByLabelText('Scan with camera');
    expect(cameraBtn).toBeTruthy();
    fireEvent.click(cameraBtn);

    // Camera scanner appears
    expect(screen.getByTestId('scan-camera-container')).toBeTruthy();

    // Input remains accessible for manual fallback typing
    fireEvent.change(input, { target: { value: 'MANUAL-SKU-99' } });
    fireEvent.submit(input.closest('form')!);

    await waitFor(() => {
      expect(onScan).toHaveBeenCalledWith('MANUAL-SKU-99');
    });
  });
});

describe('SCAN-F05 WH07 Movements Workflow', () => {
  it('lists eligible movement tasks, verifies source/destination bins and SKU, and confirms movement', async () => {
    const taskId = '77777777-7777-4777-8777-777777777777';
    const whId = '11111111-1111-4111-8111-111111111111';
    const srcLocId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const destLocId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const productId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

    const taskData = {
      id: taskId,
      taskNumber: 'MOV-20261130-001',
      taskType: 'task_movement',
      warehouseId: whId,
      clientId: '66666666-6666-4666-8666-666666666666',
      productId,
      skuCode: 'SKU-BOLT-01',
      sourceLocationId: srcLocId,
      sourceLocationCode: 'SRC-BIN-01',
      destinationLocationId: destLocId,
      destinationLocationCode: 'DST-BIN-02',
      stockState: 'available',
      targetQtyBase: 10,
      movedQtyBase: 0,
      shortageQtyBase: 0,
      remainingQtyBase: 10,
      status: 'in_progress',
      priority: 'normal',
      assignedTo: mockAuthState.user.id,
      version: 1,
      createdBy: mockAuthState.user.id,
      createdAt: '2026-11-30T10:00:00.000Z',
      updatedAt: '2026-11-30T10:00:00.000Z',
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith('/api/v1/movements/tasks?')) {
        const items = url.includes('status=in_progress') ? [taskData] : [];
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: { items } }),
        };
      }
      if (url === `/api/v1/movements/tasks/${taskId}`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: taskData }),
        };
      }
      if (url.startsWith(`/api/v1/warehouses/${whId}/locations`)) {
        if (url.includes('search=SRC-BIN-01')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                items: [
                  {
                    id: srcLocId,
                    warehouseId: whId,
                    locationCode: 'SRC-BIN-01',
                    status: 'active',
                    isLeafStorable: true,
                    isPickingEligible: true,
                    barcodeValue: 'SRC-BIN-01',
                    qrPayload: 'LOC:WH01:SRC-BIN-01',
                  },
                ],
              },
            }),
          };
        }
        if (url.includes('search=DST-BIN-02')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              data: {
                items: [
                  {
                    id: destLocId,
                    warehouseId: whId,
                    locationCode: 'DST-BIN-02',
                    status: 'active',
                    isLeafStorable: true,
                    isPickingEligible: true,
                    barcodeValue: 'DST-BIN-02',
                    qrPayload: 'LOC:WH01:DST-BIN-02',
                  },
                ],
              },
            }),
          };
        }
      }
      if (url.startsWith('/api/v1/products/lookup/barcode?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              resolution: 'exact',
              barcode: '8901111222333',
              matches: [
                {
                  productId,
                  skuCode: 'SKU-BOLT-01',
                  barcodeValue: '8901111222333',
                },
              ],
            },
          }),
        };
      }
      if (url === `/api/v1/movements/tasks/${taskId}/execute`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              task: { ...taskData, status: 'completed', remainingQtyBase: 0, movedQtyBase: 10 },
              execution: { id: 'exec-1', executionNumber: 'EXEC-001' },
            },
          }),
        };
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter>
          <ScanMovementsPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    // 1. Task listed
    await waitFor(() => expect(screen.getByText('MOV-20261130-001')).toBeTruthy());
    fireEvent.click(screen.getByText('Open Movement Task'));

    // 2. Step 1: Scan Source Location
    await waitFor(() => expect(screen.getByLabelText('1. Scan Source Location')).toBeTruthy());
    const srcInput = screen.getByLabelText('1. Scan Source Location');
    fireEvent.change(srcInput, { target: { value: 'SRC-BIN-01' } });
    fireEvent.submit(srcInput.closest('form')!);

    await waitFor(() => expect(screen.getByText('1. Source Verified:')).toBeTruthy());

    // 3. Step 2: Scan Product Barcode
    await waitFor(() => expect(screen.getByLabelText('2. Scan Product Barcode')).toBeTruthy());
    const prodInput = screen.getByLabelText('2. Scan Product Barcode');
    fireEvent.change(prodInput, { target: { value: '8901111222333' } });
    fireEvent.submit(prodInput.closest('form')!);

    await waitFor(() => expect(screen.getByText('2. Product Verified:')).toBeTruthy());

    // 4. Step 3: Scan Destination Location
    await waitFor(() => expect(screen.getByLabelText('3. Scan Destination Location')).toBeTruthy());
    const destInput = screen.getByLabelText('3. Scan Destination Location');
    fireEvent.change(destInput, { target: { value: 'DST-BIN-02' } });
    fireEvent.submit(destInput.closest('form')!);

    await waitFor(() => expect(screen.getByText('3. Destination Verified:')).toBeTruthy());

    // 5. Step 4: Confirm Movement
    await waitFor(() => expect(screen.getAllByText('Confirm Movement').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('Confirm Movement')[0]!);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/movements/tasks/${taskId}/execute`,
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"fromLocationId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"'),
        }),
      );
      expect(screen.getByText('Movement Task Completed')).toBeTruthy();
    });
  });
});

describe('SCAN-F05 WH06 Blind Cycle Counting Workflow', () => {
  it('strictly conceals expected quantities and variance from counter, and submits zero count', async () => {
    const sessionId = '99999999-9999-4999-8999-999999999999';
    const whId = '11111111-1111-4111-8111-111111111111';
    const lineId = '88888888-8888-4888-8888-888888888888';
    const locId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const prodId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

    const sessionData = {
      id: sessionId,
      countNumber: 'CC-20261130-01',
      warehouseId: whId,
      clientId: '66666666-6666-4666-8666-666666666666',
      scopeType: 'location',
      isBlind: true,
      status: 'in_progress',
      version: 1,
      createdBy: mockAuthState.user.id,
      createdAt: '2026-11-30T10:00:00.000Z',
      updatedAt: '2026-11-30T10:00:00.000Z',
      lines: [
        {
          id: lineId,
          sessionId,
          warehouseId: whId,
          clientId: '66666666-6666-4666-8666-666666666666',
          productId: prodId,
          locationId: locId,
          stockState: 'available',
          batchNumber: null,
          serialNumber: null,
          expiryDate: null,
          systemQtySnapshot: null, // Blind count redacts snapshot
          countedQtyBase: null,
          recountQtyBase: null,
          finalCountedQtyBase: null,
          varianceQtyBase: null, // Blind count redacts variance
          lineStatus: 'pending',
          adjustmentId: null,
          countedBy: null,
          countedAt: null,
          reviewedBy: null,
          reviewedAt: null,
        },
      ],
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith('/api/v1/inventory/cycle-counts?')) {
        const items = url.includes('status=in_progress') ? [sessionData] : [];
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: { items } }),
        };
      }
      if (url === `/api/v1/inventory/cycle-counts/${sessionId}`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: sessionData }),
        };
      }
      if (url.startsWith(`/api/v1/warehouses/${whId}/locations`)) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              items: [
                {
                  id: locId,
                  warehouseId: whId,
                  locationCode: 'BIN-COUNT-01',
                  status: 'active',
                  isLeafStorable: true,
                  barcodeValue: 'BIN-COUNT-01',
                  qrPayload: 'LOC:WH01:BIN-COUNT-01',
                },
              ],
            },
          }),
        };
      }
      if (url.startsWith('/api/v1/products/lookup/barcode?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              resolution: 'exact',
              barcode: '8909998887776',
              matches: [
                {
                  productId: prodId,
                  skuCode: 'SKU-COUNT-01',
                  barcodeValue: '8909998887776',
                },
              ],
            },
          }),
        };
      }
      if (url === `/api/v1/inventory/cycle-counts/${sessionId}/lines/${lineId}/count`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              ...sessionData.lines[0],
              lineStatus: 'counted',
              countedQtyBase: 0,
            },
          }),
        };
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter>
          <ScanCycleCountPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    // 1. Session listed
    await waitFor(() => expect(screen.getByText('CC-20261130-01')).toBeTruthy());
    fireEvent.click(screen.getByText('Open Session'));

    // 2. Line listed
    await waitFor(() => expect(screen.getByText('Count Line')).toBeTruthy());

    // CRITICAL SECURITY RULE: Verify expected system qty and variance are NEVER rendered
    expect(screen.queryByText(/Expected/i)).toBeNull();
    expect(screen.queryByText(/System Qty/i)).toBeNull();
    expect(screen.queryByText(/Variance/i)).toBeNull();

    fireEvent.click(screen.getByText('Count Line'));

    // 3. Step 1: Scan Location
    await waitFor(() => expect(screen.getByLabelText('1. Scan Location Barcode / QR')).toBeTruthy());
    const locInput = screen.getByLabelText('1. Scan Location Barcode / QR');
    fireEvent.change(locInput, { target: { value: 'BIN-COUNT-01' } });
    fireEvent.submit(locInput.closest('form')!);

    await waitFor(() => expect(screen.getByText('1. Location Verified:')).toBeTruthy());

    // 4. Step 2: Scan Product
    await waitFor(() => expect(screen.getByLabelText('2. Scan Product Barcode')).toBeTruthy());
    const prodInput = screen.getByLabelText('2. Scan Product Barcode');
    fireEvent.change(prodInput, { target: { value: '8909998887776' } });
    fireEvent.submit(prodInput.closest('form')!);

    await waitFor(() => expect(screen.getByText('2. Product Verified')).toBeTruthy());

    // 5. Step 3: Enter physical zero-quantity count
    const qtyInput = screen.getByLabelText(/3\. Enter Physically Counted Quantity/i) as HTMLInputElement;
    fireEvent.change(qtyInput, { target: { value: '0' } });

    // Submit count
    await waitFor(() => expect(screen.getAllByText('Submit Count').length).toBeGreaterThan(0));
    fireEvent.click(screen.getAllByText('Submit Count')[0]!);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/inventory/cycle-counts/${sessionId}/lines/${lineId}/count`,
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ countedQtyBase: 0 }),
        }),
      );
    });
  });
});
