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
import { ToastProvider } from '@ops/ui';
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
import { EmployeesPage } from '../features/users/EmployeesPage.js';
import { DashboardPage } from '../features/dashboard/DashboardPage.js';
import { OverviewPage } from '../features/foundation/OverviewPage.js';
import { DesignSystemPage } from '../features/design-system/DesignSystemPage.js';
import { SystemHealthPage } from '../features/system/SystemHealthPage.js';
import { WarehousesListPage } from '../features/warehouses/WarehousesListPage.js';
import { WarehouseDetailPage } from '../features/warehouses/WarehouseDetailPage.js';
import { ClientsListPage } from '../features/clients/ClientsListPage.js';
import { ClientDetailPage } from '../features/clients/ClientDetailPage.js';
import { ProductsListPage } from '../features/products/ProductsListPage.js';
import { ProductDetailPage } from '../features/products/ProductDetailPage.js';
import { GateWorkspacePage } from '../features/gate/GateWorkspacePage.js';
import { LabourWorkspacePage } from '../features/labour/LabourWorkspacePage.js';
import { EquipmentWorkspacePage } from '../features/equipment/EquipmentWorkspacePage.js';
import { LabelsWorkspacePage } from '../features/labels/LabelsWorkspacePage.js';
import { DamageWorkspacePage } from '../features/damage/DamageWorkspacePage.js';
import { InboundListPage } from '../features/inbound/InboundListPage.js';
import { InboundOperationsPage } from '../features/inboundOps/InboundOperationsPage.js';
import { InboundDetailPage } from '../features/inbound/InboundDetailPage.js';
import { ReceiptDetailPage } from '../features/inbound/ReceiptDetailPage.js';
import { PutawayWorkspacePage } from '../features/putaway/PutawayWorkspacePage.js';
import { PutawayTaskDetailPage } from '../features/putaway/PutawayTaskDetailPage.js';
import { InventoryWorkspacePage } from '../features/inventory/InventoryWorkspacePage.js';
import { CountGovernancePage } from '../features/countGovernance/CountGovernancePage.js';
import { OrderPromisePage } from '../features/orderPromise/OrderPromisePage.js';
import { SupplierReturnsPage } from '../features/supplierReturns/SupplierReturnsPage.js';
import { CycleCountDetailPage } from '../features/inventory/CycleCountDetailPage.js';
import { MovementsWorkspacePage } from '../features/movements/MovementsWorkspacePage.js';
import { MovementTaskDetailPage } from '../features/movements/MovementTaskDetailPage.js';
import { SlottingWorkspacePage } from '../features/slotting/SlottingWorkspacePage.js';
import { VasWorkspacePage } from '../features/vas/VasWorkspacePage.js';
import { ReplenishmentWorkspacePage } from '../features/replenishment/ReplenishmentWorkspacePage.js';
import { WorkOrchestrationPage } from '../features/work/WorkOrchestrationPage.js';
import { ConsolidationWorkspacePage } from '../features/consolidation/ConsolidationWorkspacePage.js';
import { CrossDockWorkspacePage } from '../features/crossdock/CrossDockWorkspacePage.js';
import { CapacityEnvironmentalPage } from '../features/capacity/CapacityEnvironmentalPage.js';
import { SpatialRoutingPage } from '../features/routing/SpatialRoutingPage.js';
import { OrdersWorkspacePage } from '../features/orders/OrdersWorkspacePage.js';
import { OrderDetailPage } from '../features/orders/OrderDetailPage.js';
import { PickingWorkspacePage } from '../features/picking/PickingWorkspacePage.js';
import { PickTaskDetailPage } from '../features/picking/PickTaskDetailPage.js';
import { WaveDetailPage } from '../features/picking/WaveDetailPage.js';
import { PackingWorkspacePage } from '../features/packing/PackingWorkspacePage.js';
import { PackTaskDetailPage } from '../features/packing/PackTaskDetailPage.js';
import { DispatchWorkspacePage } from '../features/dispatch/DispatchWorkspacePage.js';
import { ShipmentDetailPage } from '../features/dispatch/ShipmentDetailPage.js';
import { ReturnsWorkspacePage } from '../features/returns/ReturnsWorkspacePage.js';
import { RmaDetailPage } from '../features/returns/RmaDetailPage.js';
import { BillingWorkspacePage } from '../features/billing/BillingWorkspacePage.js';
import { StatementDetailPage } from '../features/billing/StatementDetailPage.js';
import { ReportsWorkspacePage } from '../features/reports/ReportsWorkspacePage.js';
import { IntegrationsWorkspacePage } from '../features/integrations/IntegrationsWorkspacePage.js';
import { ClientPortalPage } from '../features/portal/ClientPortalPage.js';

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
            </BrowserRouter>
            </ClientProvider>
          </WarehouseProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
