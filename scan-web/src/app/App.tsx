import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import {
  WH04_RECEIVE_ROLES,
  WH05_EXECUTE_ROLES,
  WH06_COUNT_ROLES,
  WH07_EXECUTE_ROLES,
  WH09_EXECUTE_ROLES,
  WH10_EXECUTE_ROLES,
  WH11_EXECUTE_ROLES,
  WH12_EXECUTE_ROLES,
} from '@ops/contracts';
import { ToastProvider } from '@ops/ui';
import { AuthProvider } from './AuthContext.js';
import { ProtectedRoute } from './ProtectedRoute.js';
import { LoginPage } from '../features/auth/LoginPage.js';
import { ScanHubPage } from '../features/hub/ScanHubPage.js';
import { ScanReceivingPage } from '../features/receiving/ScanReceivingPage.js';
import { ScanPutawayPage } from '../features/putaway/ScanPutawayPage.js';
import { ScanPickingPage } from '../features/picking/ScanPickingPage.js';
import { ScanPackingPage } from '../features/packing/ScanPackingPage.js';
import { ScanMovementsPage } from '../features/movements/ScanMovementsPage.js';
import { ScanCycleCountPage } from '../features/cycle-counts/ScanCycleCountPage.js';
import { ScanReturnsPage } from '../features/returns/ScanReturnsPage.js';
import { ScanProductLookupPage } from '../features/products/ScanProductLookupPage.js';
import { ScanLocationCheckPage } from '../features/capacity/ScanLocationCheckPage.js';
import { ScanInboundPalletizePage } from '../features/inboundOps/ScanInboundPalletizePage.js';
import { ScanDispatchPage } from '../features/dispatch/ScanDispatchPage.js';
import { ScanGatePage } from '../features/gate/ScanGatePage.js';
import { ScanDamagePage } from '../features/damage/ScanDamagePage.js';
import { ScanEquipmentPage } from '../features/equipment/ScanEquipmentPage.js';
import { ScanLabourPage } from '../features/labour/ScanLabourPage.js';

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <ScanHubPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/receiving"
              element={
                <ProtectedRoute allowedRoles={WH04_RECEIVE_ROLES}>
                  <ScanReceivingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/putaway"
              element={
                <ProtectedRoute allowedRoles={WH05_EXECUTE_ROLES}>
                  <ScanPutawayPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/picking"
              element={
                <ProtectedRoute allowedRoles={WH09_EXECUTE_ROLES}>
                  <ScanPickingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/packing"
              element={
                <ProtectedRoute allowedRoles={WH10_EXECUTE_ROLES}>
                  <ScanPackingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/movements"
              element={
                <ProtectedRoute allowedRoles={WH07_EXECUTE_ROLES}>
                  <ScanMovementsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cycle-counts"
              element={
                <ProtectedRoute allowedRoles={WH06_COUNT_ROLES}>
                  <ScanCycleCountPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/returns"
              element={
                <ProtectedRoute allowedRoles={WH12_EXECUTE_ROLES}>
                  <ScanReturnsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/product-lookup"
              element={
                <ProtectedRoute>
                  <ScanProductLookupPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/location-check"
              element={
                <ProtectedRoute>
                  <ScanLocationCheckPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/inbound-palletize"
              element={
                <ProtectedRoute allowedRoles={WH04_RECEIVE_ROLES}>
                  <ScanInboundPalletizePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/dispatch"
              element={
                <ProtectedRoute allowedRoles={WH11_EXECUTE_ROLES}>
                  <ScanDispatchPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/gate"
              element={
                <ProtectedRoute>
                  <ScanGatePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/damage"
              element={
                <ProtectedRoute>
                  <ScanDamagePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/equipment"
              element={
                <ProtectedRoute>
                  <ScanEquipmentPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/labour"
              element={
                <ProtectedRoute>
                  <ScanLabourPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
