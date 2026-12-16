import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import {
  DAMAGE_NAV_ROLES,
  DEV_TOOL_ROLES,
  EQUIPMENT_NAV_ROLES,
  GATE_NAV_ROLES,
  LABEL_NAV_ROLES,
  LABOUR_NAV_ROLES,
  PORTAL_NAV_ROLES,
  USER_NAV_ROLES,
  WH01_NAV_ROLES,
  WH02_NAV_ROLES,
  WH03_NAV_ROLES,
  WH04_NAV_ROLES,
  WH05_NAV_ROLES,
  WH06_NAV_ROLES,
  WH07_NAV_ROLES,
  WH08_NAV_ROLES,
  WH09_NAV_ROLES,
  WH10_NAV_ROLES,
  WH11_NAV_ROLES,
  WH12_NAV_ROLES,
  WH13_NAV_ROLES,
  WH14_FIN_READ_ROLES,
  WH14_OP_READ_ROLES,
  WH15_READ_ROLES,
  resolveDefaultLandingPath,
} from '@ops/contracts';
import { LoadingState, ToastProvider } from '@ops/ui';
import { AuthProvider, useAuth } from './AuthContext.js';
import { ClientProvider } from './ClientContext.js';
import { WarehouseProvider } from './WarehouseContext.js';
import { ErrorBoundary } from './ErrorBoundary.js';
import { ProtectedRoute } from './ProtectedRoute.js';
import { LoginPage } from '../features/auth/LoginPage.js';
import {
  AcceptInvitePage,
  ChangePasswordPage,
  ForgotPasswordPage,
  ResetPasswordPage,
} from '../features/auth/PasswordRecoveryPages.js';
const EmployeesPage = lazy(() => import('../features/users/EmployeesPage.js').then((m) => ({ default: m.EmployeesPage })));
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage.js').then((m) => ({ default: m.DashboardPage })));
const OverviewPage = lazy(() => import('../features/foundation/OverviewPage.js').then((m) => ({ default: m.OverviewPage })));
const DesignSystemPage = lazy(() => import('../features/design-system/DesignSystemPage.js').then((m) => ({ default: m.DesignSystemPage })));
const SystemHealthPage = lazy(() => import('../features/system/SystemHealthPage.js').then((m) => ({ default: m.SystemHealthPage })));
const WarehousesListPage = lazy(() => import('../features/warehouses/WarehousesListPage.js').then((m) => ({ default: m.WarehousesListPage })));
const WarehouseDetailPage = lazy(() => import('../features/warehouses/WarehouseDetailPage.js').then((m) => ({ default: m.WarehouseDetailPage })));
const ClientsListPage = lazy(() => import('../features/clients/ClientsListPage.js').then((m) => ({ default: m.ClientsListPage })));
const ClientDetailPage = lazy(() => import('../features/clients/ClientDetailPage.js').then((m) => ({ default: m.ClientDetailPage })));
const ProductsListPage = lazy(() => import('../features/products/ProductsListPage.js').then((m) => ({ default: m.ProductsListPage })));
const ProductDetailPage = lazy(() => import('../features/products/ProductDetailPage.js').then((m) => ({ default: m.ProductDetailPage })));
const GateWorkspacePage = lazy(() => import('../features/gate/GateWorkspacePage.js').then((m) => ({ default: m.GateWorkspacePage })));
const LabourWorkspacePage = lazy(() => import('../features/labour/LabourWorkspacePage.js').then((m) => ({ default: m.LabourWorkspacePage })));
const EquipmentWorkspacePage = lazy(() => import('../features/equipment/EquipmentWorkspacePage.js').then((m) => ({ default: m.EquipmentWorkspacePage })));
const LabelsWorkspacePage = lazy(() => import('../features/labels/LabelsWorkspacePage.js').then((m) => ({ default: m.LabelsWorkspacePage })));
const DamageWorkspacePage = lazy(() => import('../features/damage/DamageWorkspacePage.js').then((m) => ({ default: m.DamageWorkspacePage })));
const InboundListPage = lazy(() => import('../features/inbound/InboundListPage.js').then((m) => ({ default: m.InboundListPage })));
const InboundOperationsPage = lazy(() => import('../features/inboundOps/InboundOperationsPage.js').then((m) => ({ default: m.InboundOperationsPage })));
const InboundDetailPage = lazy(() => import('../features/inbound/InboundDetailPage.js').then((m) => ({ default: m.InboundDetailPage })));
const ReceiptDetailPage = lazy(() => import('../features/inbound/ReceiptDetailPage.js').then((m) => ({ default: m.ReceiptDetailPage })));
const PutawayWorkspacePage = lazy(() => import('../features/putaway/PutawayWorkspacePage.js').then((m) => ({ default: m.PutawayWorkspacePage })));
const PutawayTaskDetailPage = lazy(() => import('../features/putaway/PutawayTaskDetailPage.js').then((m) => ({ default: m.PutawayTaskDetailPage })));
const InventoryWorkspacePage = lazy(() => import('../features/inventory/InventoryWorkspacePage.js').then((m) => ({ default: m.InventoryWorkspacePage })));
const CountGovernancePage = lazy(() => import('../features/countGovernance/CountGovernancePage.js').then((m) => ({ default: m.CountGovernancePage })));
const OrderPromisePage = lazy(() => import('../features/orderPromise/OrderPromisePage.js').then((m) => ({ default: m.OrderPromisePage })));
const SupplierReturnsPage = lazy(() => import('../features/supplierReturns/SupplierReturnsPage.js').then((m) => ({ default: m.SupplierReturnsPage })));
const CycleCountDetailPage = lazy(() => import('../features/inventory/CycleCountDetailPage.js').then((m) => ({ default: m.CycleCountDetailPage })));
const MovementsWorkspacePage = lazy(() => import('../features/movements/MovementsWorkspacePage.js').then((m) => ({ default: m.MovementsWorkspacePage })));
const MovementTaskDetailPage = lazy(() => import('../features/movements/MovementTaskDetailPage.js').then((m) => ({ default: m.MovementTaskDetailPage })));
const SlottingWorkspacePage = lazy(() => import('../features/slotting/SlottingWorkspacePage.js').then((m) => ({ default: m.SlottingWorkspacePage })));
const VasWorkspacePage = lazy(() => import('../features/vas/VasWorkspacePage.js').then((m) => ({ default: m.VasWorkspacePage })));
const ReplenishmentWorkspacePage = lazy(() => import('../features/replenishment/ReplenishmentWorkspacePage.js').then((m) => ({ default: m.ReplenishmentWorkspacePage })));
const WorkOrchestrationPage = lazy(() => import('../features/work/WorkOrchestrationPage.js').then((m) => ({ default: m.WorkOrchestrationPage })));
const ConsolidationWorkspacePage = lazy(() => import('../features/consolidation/ConsolidationWorkspacePage.js').then((m) => ({ default: m.ConsolidationWorkspacePage })));
const CrossDockWorkspacePage = lazy(() => import('../features/crossdock/CrossDockWorkspacePage.js').then((m) => ({ default: m.CrossDockWorkspacePage })));
const CapacityEnvironmentalPage = lazy(() => import('../features/capacity/CapacityEnvironmentalPage.js').then((m) => ({ default: m.CapacityEnvironmentalPage })));
const SpatialRoutingPage = lazy(() => import('../features/routing/SpatialRoutingPage.js').then((m) => ({ default: m.SpatialRoutingPage })));
const OrdersWorkspacePage = lazy(() => import('../features/orders/OrdersWorkspacePage.js').then((m) => ({ default: m.OrdersWorkspacePage })));
const OrderDetailPage = lazy(() => import('../features/orders/OrderDetailPage.js').then((m) => ({ default: m.OrderDetailPage })));
const PickingWorkspacePage = lazy(() => import('../features/picking/PickingWorkspacePage.js').then((m) => ({ default: m.PickingWorkspacePage })));
const PickTaskDetailPage = lazy(() => import('../features/picking/PickTaskDetailPage.js').then((m) => ({ default: m.PickTaskDetailPage })));
const WaveDetailPage = lazy(() => import('../features/picking/WaveDetailPage.js').then((m) => ({ default: m.WaveDetailPage })));
const PackingWorkspacePage = lazy(() => import('../features/packing/PackingWorkspacePage.js').then((m) => ({ default: m.PackingWorkspacePage })));
const PackTaskDetailPage = lazy(() => import('../features/packing/PackTaskDetailPage.js').then((m) => ({ default: m.PackTaskDetailPage })));
const DispatchWorkspacePage = lazy(() => import('../features/dispatch/DispatchWorkspacePage.js').then((m) => ({ default: m.DispatchWorkspacePage })));
const ShipmentDetailPage = lazy(() => import('../features/dispatch/ShipmentDetailPage.js').then((m) => ({ default: m.ShipmentDetailPage })));
const ReturnsWorkspacePage = lazy(() => import('../features/returns/ReturnsWorkspacePage.js').then((m) => ({ default: m.ReturnsWorkspacePage })));
const RmaDetailPage = lazy(() => import('../features/returns/RmaDetailPage.js').then((m) => ({ default: m.RmaDetailPage })));
const BillingWorkspacePage = lazy(() => import('../features/billing/BillingWorkspacePage.js').then((m) => ({ default: m.BillingWorkspacePage })));
const StatementDetailPage = lazy(() => import('../features/billing/StatementDetailPage.js').then((m) => ({ default: m.StatementDetailPage })));
const ReportsWorkspacePage = lazy(() => import('../features/reports/ReportsWorkspacePage.js').then((m) => ({ default: m.ReportsWorkspacePage })));
const IntegrationsWorkspacePage = lazy(() => import('../features/integrations/IntegrationsWorkspacePage.js').then((m) => ({ default: m.IntegrationsWorkspacePage })));
const ClientPortalPage = lazy(() => import('../features/portal/ClientPortalPage.js').then((m) => ({ default: m.ClientPortalPage })));

const WH14_ROUTE_ROLES = [...new Set([...WH14_OP_READ_ROLES, ...WH14_FIN_READ_ROLES])];

function RoleLandingRedirect() {
  const { hasAnyRole } = useAuth();
  return <Navigate to={resolveDefaultLandingPath(hasAnyRole)} replace />;
}

export function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <WarehouseProvider>
            <ClientProvider>
              <BrowserRouter>
            <Suspense fallback={<LoadingState message="Loading workspace..." />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/accept-invite" element={<AcceptInvitePage />} />
              <Route
                path="/change-password"
                element={
                  <ProtectedRoute>
                    <ChangePasswordPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/users"
                element={
                  <ProtectedRoute allowedRoles={USER_NAV_ROLES}>
                    <EmployeesPage />
                  </ProtectedRoute>
                }
              />

              {/* Primary Operational WMS Routes */}
              <Route
                path="/"
                element={
                  <ProtectedRoute>
                    <RoleLandingRedirect />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/warehouses"
                element={
                  <ProtectedRoute allowedRoles={WH01_NAV_ROLES}>
                    <WarehousesListPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/warehouses/:warehouseId"
                element={
                  <ProtectedRoute allowedRoles={WH01_NAV_ROLES}>
                    <WarehouseDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/clients"
                element={
                  <ProtectedRoute allowedRoles={WH02_NAV_ROLES}>
                    <ClientsListPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/clients/:clientId"
                element={
                  <ProtectedRoute allowedRoles={WH02_NAV_ROLES}>
                    <ClientDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/products"
                element={
                  <ProtectedRoute allowedRoles={WH03_NAV_ROLES}>
                    <ProductsListPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/products/:productId"
                element={
                  <ProtectedRoute allowedRoles={WH03_NAV_ROLES}>
                    <ProductDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/gate"
                element={
                  <ProtectedRoute allowedRoles={GATE_NAV_ROLES}>
                    <GateWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/labour"
                element={
                  <ProtectedRoute allowedRoles={LABOUR_NAV_ROLES}>
                    <LabourWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/equipment"
                element={
                  <ProtectedRoute allowedRoles={EQUIPMENT_NAV_ROLES}>
                    <EquipmentWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/labels"
                element={
                  <ProtectedRoute allowedRoles={LABEL_NAV_ROLES}>
                    <LabelsWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inbound"
                element={
                  <ProtectedRoute allowedRoles={WH04_NAV_ROLES}>
                    <InboundListPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inbound-operations"
                element={
                  <ProtectedRoute allowedRoles={WH04_NAV_ROLES}>
                    <InboundOperationsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inbound/:inboundId"
                element={
                  <ProtectedRoute allowedRoles={WH04_NAV_ROLES}>
                    <InboundDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inbound/receipts/:receiptId"
                element={
                  <ProtectedRoute allowedRoles={WH04_NAV_ROLES}>
                    <ReceiptDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/putaway"
                element={
                  <ProtectedRoute allowedRoles={WH05_NAV_ROLES}>
                    <PutawayWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/putaway/tasks/:taskId"
                element={
                  <ProtectedRoute allowedRoles={WH05_NAV_ROLES}>
                    <PutawayTaskDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inventory"
                element={
                  <ProtectedRoute allowedRoles={WH06_NAV_ROLES}>
                    <InventoryWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/count-governance"
                element={
                  <ProtectedRoute allowedRoles={WH06_NAV_ROLES}>
                    <CountGovernancePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/order-promise"
                element={
                  <ProtectedRoute allowedRoles={WH08_NAV_ROLES}>
                    <OrderPromisePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inventory/cycle-counts/:sessionId"
                element={
                  <ProtectedRoute allowedRoles={WH06_NAV_ROLES}>
                    <CycleCountDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/movements"
                element={
                  <ProtectedRoute allowedRoles={WH07_NAV_ROLES}>
                    <MovementsWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/movements/tasks/:taskId"
                element={
                  <ProtectedRoute allowedRoles={WH07_NAV_ROLES}>
                    <MovementTaskDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/slotting"
                element={
                  <ProtectedRoute allowedRoles={WH07_NAV_ROLES}>
                    <SlottingWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/vas"
                element={
                  <ProtectedRoute allowedRoles={WH06_NAV_ROLES}>
                    <VasWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/replenishment"
                element={
                  <ProtectedRoute allowedRoles={WH07_NAV_ROLES}>
                    <ReplenishmentWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/cross-docking"
                element={
                  <ProtectedRoute allowedRoles={WH07_NAV_ROLES}>
                    <CrossDockWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/capacity-environment"
                element={
                  <ProtectedRoute allowedRoles={WH01_NAV_ROLES}>
                    <CapacityEnvironmentalPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/work"
                element={
                  <ProtectedRoute allowedRoles={WH07_NAV_ROLES}>
                    <WorkOrchestrationPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/routing"
                element={
                  <ProtectedRoute allowedRoles={WH01_NAV_ROLES}>
                    <SpatialRoutingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/orders"
                element={
                  <ProtectedRoute allowedRoles={WH08_NAV_ROLES}>
                    <OrdersWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/orders/:orderId"
                element={
                  <ProtectedRoute allowedRoles={WH08_NAV_ROLES}>
                    <OrderDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/picking"
                element={
                  <ProtectedRoute allowedRoles={WH09_NAV_ROLES}>
                    <PickingWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/picking/tasks/:taskId"
                element={
                  <ProtectedRoute allowedRoles={WH09_NAV_ROLES}>
                    <PickTaskDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/picking/waves/:waveId"
                element={
                  <ProtectedRoute allowedRoles={WH09_NAV_ROLES}>
                    <WaveDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/packing"
                element={
                  <ProtectedRoute allowedRoles={WH10_NAV_ROLES}>
                    <PackingWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/consolidation"
                element={
                  <ProtectedRoute allowedRoles={WH10_NAV_ROLES}>
                    <ConsolidationWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/packing/tasks/:taskId"
                element={
                  <ProtectedRoute allowedRoles={WH10_NAV_ROLES}>
                    <PackTaskDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dispatch"
                element={
                  <ProtectedRoute allowedRoles={WH11_NAV_ROLES}>
                    <DispatchWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dispatch/shipments/:shipmentId"
                element={
                  <ProtectedRoute allowedRoles={WH11_NAV_ROLES}>
                    <ShipmentDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/returns"
                element={
                  <ProtectedRoute allowedRoles={WH12_NAV_ROLES}>
                    <ReturnsWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/returns/rmas/:rmaId"
                element={
                  <ProtectedRoute allowedRoles={WH12_NAV_ROLES}>
                    <RmaDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/supplier-returns"
                element={
                  <ProtectedRoute allowedRoles={WH12_NAV_ROLES}>
                    <SupplierReturnsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/damage"
                element={
                  <ProtectedRoute allowedRoles={DAMAGE_NAV_ROLES}>
                    <DamageWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/billing"
                element={
                  <ProtectedRoute allowedRoles={WH13_NAV_ROLES}>
                    <BillingWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/billing/statements/:statementId"
                element={
                  <ProtectedRoute allowedRoles={WH13_NAV_ROLES}>
                    <StatementDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedRoute allowedRoles={WH14_ROUTE_ROLES}>
                    <ReportsWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/integrations"
                element={
                  <ProtectedRoute allowedRoles={WH15_READ_ROLES}>
                    <IntegrationsWorkspacePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/portal"
                element={
                  <ProtectedRoute allowedRoles={PORTAL_NAV_ROLES}>
                    <ClientPortalPage />
                  </ProtectedRoute>
                }
              />

              {/* Isolated Internal Developer Tools (restricted to warehouse_admin) */}
              <Route
                path="/dev"
                element={
                  <ProtectedRoute allowedRoles={DEV_TOOL_ROLES}>
                    <OverviewPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dev/design-system"
                element={
                  <ProtectedRoute allowedRoles={DEV_TOOL_ROLES}>
                    <DesignSystemPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dev/health"
                element={
                  <ProtectedRoute allowedRoles={DEV_TOOL_ROLES}>
                    <SystemHealthPage />
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
            </BrowserRouter>
            </ClientProvider>
          </WarehouseProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
