import React from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import AppShell from './components/AppShell';
import Inventory from './pages/Inventory';
import ItemConversion from './pages/ItemConversion';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Register from './pages/Register';
import Sales from './pages/Sales';
import Exchange from './pages/Exchange';
import ItemInput from './pages/ItemInput';
import DailySales from './pages/DailySales';
import HistorySales from './pages/HistorySales';
import OwedMoney from './pages/OwedMoney';
import Tasks from './pages/Tasks';
import TaskEmployee from './pages/TaskEmployee';
import TaskHistory from './pages/TaskHistory';
import DataAnalysis from './pages/DataAnalysis';
import TrusteeCommission from './pages/TrusteeCommission';
import SaleDetail from './pages/SaleDetail';
import EmployeeAccounts from './pages/EmployeeAccounts';
import BranchesPage from './pages/Branches';
import NotificationSoundPage from './pages/NotificationSound';
import IncomingCallPage from './pages/IncomingCall';
import ItemPricing from './pages/ItemPricing';
import PlainClothPricing from './pages/PlainClothPricing';
import SalesCommission from './pages/SalesCommission';
import CommissionPayouts from './pages/CommissionPayouts';
import ActivityHistory from './pages/ActivityHistory';
import ActivityHistoryDetail from './pages/ActivityHistoryDetail';
import Attendance from './pages/Attendance';
import AttendanceCheckIn from './pages/AttendanceCheckIn';
import AttendancePhotos from './pages/AttendancePhotos';
import CustomerQueue from './pages/CustomerQueue';
import Tailors from './pages/Tailors';
import { AUTH_USER_UPDATED, getCurrentUser, isAuthenticated, refreshCurrentUser } from './lib/auth';
import { canAccessAdminRoute, canAccessRoute, firstAccessibleRoute } from './lib/dashboardSettings';

function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [userVersion, setUserVersion] = React.useState(0);
  const user = React.useMemo(() => getCurrentUser(), [userVersion, location.pathname]);

  React.useEffect(() => {
    const sync = () => setUserVersion((current) => current + 1);
    window.addEventListener(AUTH_USER_UPDATED, sync);
    void refreshCurrentUser().catch(() => undefined);
    return () => window.removeEventListener(AUTH_USER_UPDATED, sync);
  }, []);

  if (!isAuthenticated()) {
    return <Navigate to="/login" replace />;
  }

  if (!canAccessAdminRoute(user, location.pathname)) {
    return <Navigate to={firstAccessibleRoute(user)} replace />;
  }

  if (!canAccessRoute(user, location.pathname)) {
    const next = firstAccessibleRoute(user);
    if (next !== location.pathname) {
      return <Navigate to={next} replace />;
    }
  }

  return <AppShell>{children}</AppShell>;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/incoming-call" element={<IncomingCallPage />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedLayout>
              <Dashboard />
            </ProtectedLayout>
          }
        />
        <Route
          path="/item-pricing"
          element={
            <ProtectedLayout>
              <ItemPricing />
            </ProtectedLayout>
          }
        />
        <Route
          path="/plain-cloth"
          element={
            <ProtectedLayout>
              <PlainClothPricing />
            </ProtectedLayout>
          }
        />
        <Route
          path="/sales-commission"
          element={
            <ProtectedLayout>
              <SalesCommission />
            </ProtectedLayout>
          }
        />
        <Route
          path="/commission-payouts"
          element={
            <ProtectedLayout>
              <CommissionPayouts />
            </ProtectedLayout>
          }
        />
        <Route
          path="/inventory"
          element={
            <ProtectedLayout>
              <Inventory />
            </ProtectedLayout>
          }
        />
        <Route
          path="/inventory/convert"
          element={
            <ProtectedLayout>
              <ItemConversion />
            </ProtectedLayout>
          }
        />
        <Route
          path="/sales"
          element={
            <ProtectedLayout>
              <Sales />
            </ProtectedLayout>
          }
        />
        <Route
          path="/exchange"
          element={
            <ProtectedLayout>
              <Exchange />
            </ProtectedLayout>
          }
        />
        <Route
          path="/item-input"
          element={
            <ProtectedLayout>
              <ItemInput />
            </ProtectedLayout>
          }
        />
        <Route
          path="/sales/:id"
          element={
            <ProtectedLayout>
              <SaleDetail />
            </ProtectedLayout>
          }
        />
        <Route
          path="/sales/daily"
          element={
            <ProtectedLayout>
              <DailySales />
            </ProtectedLayout>
          }
        />
        <Route
          path="/sales/history"
          element={
            <ProtectedLayout>
              <HistorySales />
            </ProtectedLayout>
          }
        />
        <Route
          path="/sales/owed"
          element={
            <ProtectedLayout>
              <OwedMoney />
            </ProtectedLayout>
          }
        />
        <Route
          path="/tasks"
          element={
            <ProtectedLayout>
              <Tasks />
            </ProtectedLayout>
          }
        />
        <Route
          path="/task-employee"
          element={
            <ProtectedLayout>
              <TaskEmployee />
            </ProtectedLayout>
          }
        />
        <Route
          path="/task-history"
          element={
            <ProtectedLayout>
              <TaskHistory />
            </ProtectedLayout>
          }
        />
        <Route
          path="/attendance/check-in"
          element={
            <ProtectedLayout>
              <AttendanceCheckIn />
            </ProtectedLayout>
          }
        />
        <Route
          path="/attendance/photos"
          element={
            <ProtectedLayout>
              <AttendancePhotos />
            </ProtectedLayout>
          }
        />
        <Route
          path="/attendance"
          element={
            <ProtectedLayout>
              <Attendance />
            </ProtectedLayout>
          }
        />
        <Route
          path="/customer-queue"
          element={
            <ProtectedLayout>
              <CustomerQueue />
            </ProtectedLayout>
          }
        />
        <Route
          path="/tailors"
          element={
            <ProtectedLayout>
              <Tailors />
            </ProtectedLayout>
          }
        />
        <Route
          path="/analytics"
          element={
            <ProtectedLayout>
              <DataAnalysis />
            </ProtectedLayout>
          }
        />
        <Route
          path="/trustee-commission"
          element={
            <ProtectedLayout>
              <TrusteeCommission />
            </ProtectedLayout>
          }
        />
        <Route
          path="/activity-history/:id"
          element={
            <ProtectedLayout>
              <ActivityHistoryDetail />
            </ProtectedLayout>
          }
        />
        <Route
          path="/activity-history"
          element={
            <ProtectedLayout>
              <ActivityHistory />
            </ProtectedLayout>
          }
        />
        <Route
          path="/employee-accounts"
          element={
            <ProtectedLayout>
              <EmployeeAccounts />
            </ProtectedLayout>
          }
        />
        <Route
          path="/branches"
          element={
            <ProtectedLayout>
              <BranchesPage />
            </ProtectedLayout>
          }
        />
        <Route
          path="/notification-sound"
          element={
            <ProtectedLayout>
              <NotificationSoundPage />
            </ProtectedLayout>
          }
        />
        <Route path="/" element={<Navigate to="/dashboard" />} />
        <Route path="*" element={<Navigate to="/login" />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
