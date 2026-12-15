import { Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import ProtectedLayout from './components/ProtectedLayout';
import HomePage from './pages/HomePage';
import SearchRequests from './pages/SearchRequests';
import LoginPage from './pages/LoginPage';
import Dashboard from './pages/Dashboard';
import DevInbox from './pages/DevInbox';
import RequestForm from './pages/RequestForm';
import InternalRequestForm from './pages/InternalRequestForm';
import RequestDetail from './pages/RequestDetail';
import AdminPanel from './pages/AdminPanel';
import UserManagement from './pages/UserManagement';
import ModuleManagement from './pages/ModuleManagement';
import DepartmentManagement from './pages/DepartmentManagement';
import AreaManagement from './pages/AreaManagement';
import ServiceTicketDashboard from './pages/ServiceTicketDashboard';
import ServiceTicketForm from './pages/ServiceTicketForm';
import ServiceTicketRate from './pages/ServiceTicketRate';
import MetricsDashboard from './pages/MetricsDashboard';

const REPORTING_ROLES = [
  'super_admin',
  'admin',
  'director',
  'sub_director',
  'jefe_area',
  'jefe_st',
];

const INTERNAL_INTAKE_ROLES = [
  'super_admin',
  'admin',
  'director',
  'sub_director',
  'jefe_area',
  'jefe_st',
];

const SYSTEMS_ADMIN_ROLES = ['super_admin', 'admin', 'director', 'sub_director'];

function SystemsModulesRoute() {
  return (
    <RoleGuard allowedRoles={SYSTEMS_ADMIN_ROLES}>
      <ModuleManagement />
    </RoleGuard>
  );
}

function NewRequestRoute() {
  const { user } = useAuth();
  if (user && INTERNAL_INTAKE_ROLES.includes(user.role)) {
    return <InternalRequestForm />;
  }
  return <RequestForm />;
}

function RoleGuard({ allowedRoles, children }) {
  const { user } = useAuth();
  if (!user || !allowedRoles.includes(user.role)) {
    const fallback = user?.role === 'developer' ? '/dev/inbox' : '/dashboard';
    return <Navigate to={fallback} replace />;
  }
  return children;
}

function ThemedToaster() {
  const { isDark } = useTheme();
  return (
    <Toaster
      position="top-right"
      toastOptions={
        isDark
          ? {
              style: {
                background: '#162219',
                color: '#E8F3E4',
                border: '1px solid #2E4B35',
                boxShadow: '0 10px 25px rgba(0, 0, 0, 0.5)',
              },
            }
          : undefined
      }
    />
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <ThemedToaster />
        <Routes>
        {/* Página de inicio pública */}
        <Route path="/" element={<HomePage />} />

        {/* Búsqueda pública de solicitudes */}
        <Route path="/buscar" element={<SearchRequests />} />

        {/* Formulario público para crear solicitud */}
        <Route path="/solicitud" element={<RequestForm />} />
        <Route path="/servicio-tecnico/nuevo" element={<ServiceTicketForm />} />
        <Route path="/servicio-tecnico/calificar" element={<ServiceTicketRate />} />
        <Route path="/servicio-tecnico/calificar/:code" element={<ServiceTicketRate />} />

        {/* Acceso para el equipo de Desarrollo / Sistemas */}
        <Route path="/login" element={<LoginPage />} />

        {/* Panel de administración y gestión protegido */}
        <Route element={<ProtectedLayout />}>
          <Route path="/dev/inbox" element={<DevInbox />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/requests/new" element={<NewRequestRoute />} />
          <Route path="/requests/:id" element={<RequestDetail />} />
          <Route path="/admin" element={<AdminPanel />} />
          <Route path="/admin/users" element={<UserManagement />} />
          <Route path="/admin/modules" element={<SystemsModulesRoute />} />
          <Route path="/admin/systems" element={<SystemsModulesRoute />} />
          <Route path="/admin/departments" element={<DepartmentManagement />} />
          <Route path="/admin/areas" element={<AreaManagement />} />
          <Route path="/servicio-tecnico" element={<ServiceTicketDashboard />} />
          <Route
            path="/admin/metrics"
            element={(
              <RoleGuard allowedRoles={REPORTING_ROLES}>
                <MetricsDashboard />
              </RoleGuard>
            )}
          />
        </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </ThemeProvider>
  );
}
