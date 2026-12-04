// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/app/AuthContext.js';
import { ProtectedRoute } from '../src/app/ProtectedRoute.js';
import { CameraScanner } from '../src/components/CameraScanner.js';
import { ScanShell } from '../src/layouts/ScanShell.js';
import { apiFetch, setBearerToken, setCsrfToken } from '../src/services/apiClient.js';
import {
  clearOfflineMutations,
  enqueueOfflineMutation,
  flushOfflineMutations,
  listOfflineMutations,
  setOfflineQueueUser,
} from '../src/services/offlineQueue.js';
import { confirmPick, loginWithCredentials, logoutSession } from '../src/services/scanApi.js';

function ok(data: unknown) {
  return new Response(JSON.stringify({ success: true, data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function sessionFor(id: string, tok: string, mustChangePassword = false) {
  return {
    csrfToken: `csrf-${id}`,
    bearerToken: tok,
    user: {
      id,
      email: `${id}@harda-qa.local`,
      fullName: id,
      roles: ['picking_operator'],
      warehouseIds: ['wh1'],
      hasGlobalWarehouseAccess: false,
      mustChangePassword,
    },
  };
}

describe('P11 scan-web remediation regression tests', () => {
  beforeEach(() => {
    setOfflineQueueUser(null);
    clearOfflineMutations();
    sessionStorage.clear();
    setBearerToken(null);
    setCsrfToken(null);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  });

  it('P11-01 & P11-02: logoutSession clears offline queue and bearer token even if logout request fails', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/auth/login')) return ok(sessionFor('userA', 'tokA-123'));
      if (url.includes('/auth/logout')) throw new TypeError('Network down');
      return ok({});
    });
    vi.stubGlobal('fetch', fetchMock);

    await loginWithCredentials({ email: 'a@harda-qa.local', password: 'pw' });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    await expect(
      confirmPick('task-1', { pickedQtyBase: 2, idempotencyKey: 'k-p11-1' } as never),
    ).rejects.toThrow(/queued/);
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    expect(listOfflineMutations()).toHaveLength(1);

    await expect(logoutSession()).rejects.toThrow();
    expect(sessionStorage.getItem('ops_scan_bearer_token')).toBeNull();
    expect(listOfflineMutations()).toHaveLength(0);
  });

  it('P11-03 & P11-04: concurrent enqueue during flush is preserved and overlapping flushes do not duplicate', async () => {
    enqueueOfflineMutation({ url: '/api/v1/x/1', method: 'POST', body: '{}', idempotencyKey: 'k-a' });
    let resolveFirst!: () => void;
    const firstGate = new Promise<void>((r) => {
      resolveFirst = r;
    });
    const sentIds: string[] = [];

    const p1 = flushOfflineMutations(async (item) => {
      sentIds.push(item.id);
      await firstGate;
      enqueueOfflineMutation({ url: '/api/v1/x/2', method: 'POST', body: '{}', idempotencyKey: 'k-b' });
      return { ok: true };
    });
    const p2 = flushOfflineMutations(async (item) => {
      sentIds.push(item.id);
      return { ok: true };
    });

    resolveFirst();
    await Promise.all([p1, p2]);
    expect(sentIds).toHaveLength(1);
    expect(listOfflineMutations().map((m) => m.idempotencyKey)).toEqual(['k-b']);
  });

  it('P11-05: mustChangePassword blocks scan workflows and renders password change form', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ok(sessionFor('tempUser', 'tok-temp', true))),
    );
    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<div>LOGIN</div>} />
            <Route element={<ProtectedRoute />}>
              <Route path="/" element={<div>SCAN HUB</div>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByText('Password Change Required');
    expect(screen.queryByText('SCAN HUB')).toBeNull();
  });

  it('P11-06: CameraScanner stops tracks if stream resolves after unmount', async () => {
    const stopSpy = vi.fn();
    let resolveStream!: (stream: MediaStream) => void;
    const streamPromise = new Promise<MediaStream>((resolve) => {
      resolveStream = resolve;
    });

    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(() => streamPromise) },
    });

    const { unmount } = render(<CameraScanner onScan={vi.fn()} onClose={vi.fn()} />);
    unmount();

    await act(async () => {
      resolveStream({ getTracks: () => [{ stop: stopSpy }], getVideoTracks: () => [] } as unknown as MediaStream);
      await Promise.resolve();
    });

    expect(stopSpy).toHaveBeenCalledTimes(1);
  });

  it('P11-07: ScanShell parks permanent 4xx errors (403/404/422) as conflict instead of retrying forever', async () => {
    enqueueOfflineMutation({
      url: '/api/v1/picking/tasks/t1/confirm-pick',
      method: 'POST',
      body: '{}',
      idempotencyKey: 'k-perm-422',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/auth/me')) return ok(sessionFor('op1', 'tok-op1'));
        return new Response(JSON.stringify({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid' } }), {
          status: 422,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthProvider>
          <ScanShell title="Test">
            <div>Body</div>
          </ScanShell>
        </AuthProvider>
      </MemoryRouter>,
    );

    await screen.findByText('Body');
    await act(async () => {
      window.dispatchEvent(new Event('online'));
      await new Promise((r) => setTimeout(r, 20));
    });

    const remaining = listOfflineMutations();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.status).toBe('conflict');
    expect(apiFetch).toBeDefined();
  });
});
