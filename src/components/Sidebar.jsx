import { NavLink } from 'react-router-dom';

const icons = {
  requests: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  ),
  newRequest: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="12" y1="18" x2="12" y2="12" />
      <line x1="9" y1="15" x2="15" y2="15" />
    </svg>
  ),
  admin: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  ),
  users: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  modules: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" />
      <rect x="14" y="3" width="7" height="7" />
      <rect x="14" y="14" width="7" height="7" />
      <rect x="3" y="14" width="7" height="7" />
    </svg>
  ),
  metrics: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
    </svg>
  ),
  inbox: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
      <path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </svg>
  ),
  publicPortal: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
  ),
};

const requesterLinks = [
  { to: '/dashboard', label: 'Mis Solicitudes', icon: icons.requests },
  { to: '/requests/new', label: 'Nueva Solicitud', icon: icons.newRequest },
];

const developerLinks = [
  { to: '/dev/inbox', label: 'Bandeja de Entrada', icon: icons.inbox },
  { to: '/dashboard', label: 'Todas las Solicitudes', icon: icons.requests },
  { to: '/servicio-tecnico', label: 'Servicio Técnico', icon: icons.inbox },
];

const tecnicoLinks = [
  { to: '/dev/inbox', label: 'Bandeja de Entrada', icon: icons.inbox },
  { to: '/dashboard', label: 'Mis Asignadas', icon: icons.requests },
  { to: '/servicio-tecnico', label: 'Servicio Técnico', icon: icons.inbox },
];

const recepcionLinks = [
  { to: '/dashboard', label: 'Todas las Solicitudes', icon: icons.requests },
  { to: '/dev/inbox', label: 'Bandeja de Entrada', icon: icons.inbox },
  { to: '/servicio-tecnico', label: 'Servicio Técnico', icon: icons.inbox },
];

const jefeAreaLinks = [
  { to: '/dashboard', label: 'Solicitudes del Área', icon: icons.requests },
  { to: '/requests/new', label: 'Nueva Solicitud', icon: icons.newRequest },
  { to: '/dev/inbox', label: 'Bandeja de Entrada', icon: icons.inbox },
  { to: '/admin/users', label: 'Usuarios del Área', icon: icons.users },
  { to: '/admin/metrics', label: 'Control y Reportes', icon: icons.metrics },
];

const directorLinks = [
  { to: '/dashboard', label: 'Solicitudes', icon: icons.requests },
  { to: '/requests/new', label: 'Nueva Solicitud', icon: icons.newRequest },
  { to: '/dev/inbox', label: 'Bandeja de Entrada', icon: icons.inbox },
  { to: '/servicio-tecnico', label: 'Servicio Técnico', icon: icons.inbox },
  { to: '/admin', label: 'Panel Admin', icon: icons.admin },
  { to: '/admin/users', label: 'Usuarios', icon: icons.users },
  { to: '/admin/systems', label: 'Sistemas y Módulos', icon: icons.modules },
  { to: '/admin/departments', label: 'Departamentos', icon: icons.admin },
  { to: '/admin/areas', label: 'Áreas', icon: icons.modules },
  { to: '/admin/metrics', label: 'Control y Reportes', icon: icons.metrics },
];

const subDirectorLinks = [
  { to: '/dashboard', label: 'Solicitudes', icon: icons.requests },
  { to: '/requests/new', label: 'Nueva Solicitud', icon: icons.newRequest },
  { to: '/dev/inbox', label: 'Bandeja de Entrada', icon: icons.inbox },
  { to: '/admin/users', label: 'Usuarios', icon: icons.users },
  { to: '/admin/systems', label: 'Sistemas y Módulos', icon: icons.modules },
  { to: '/admin/metrics', label: 'Control y Reportes', icon: icons.metrics },
];

const jefeStLinks = [
  { to: '/servicio-tecnico', label: 'Servicio Técnico', icon: icons.inbox },
  { to: '/requests/new', label: 'Nueva Solicitud', icon: icons.newRequest },
  { to: '/dashboard', label: 'Solicitudes ST', icon: icons.requests },
  { to: '/admin/metrics', label: 'Control y Reportes', icon: icons.metrics },
];

const linkMap = {
  requester: requesterLinks,
  developer: developerLinks,
  tecnico: tecnicoLinks,
  recepcion: recepcionLinks,
  jefe_area: jefeAreaLinks,
  jefe_st: jefeStLinks,
  director: directorLinks,
  sub_director: subDirectorLinks,
  super_admin: directorLinks,
  admin: directorLinks,
};

export default function Sidebar({ role, collapsed, toggleCollapse, onNavClick }) {
  const links = linkMap[role] || requesterLinks;

  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="sidebar-logo">
        <div className="logo-brand">
          <div className="logo-icon">P</div>
          {!collapsed && (
            <div className="logo-text-group">
              <h2>Portal</h2>
              <span className="sidebar-subtitle">Sistemas & Admin</span>
            </div>
          )}
        </div>
        <button
          type="button"
          className="sidebar-collapse-toggle"
          onClick={toggleCollapse}
          title={collapsed ? 'Expandir menú' : 'Colapsar menú'}
          aria-label={collapsed ? 'Expandir menú' : 'Colapsar menú'}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ transform: collapsed ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.3s ease' }}
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
      </div>

      <nav className="sidebar-nav">
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === '/dashboard'}
            onClick={onNavClick}
            className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
            title={collapsed ? link.label : undefined}
          >
            <span className="sidebar-link-icon">{link.icon}</span>
            {!collapsed && <span className="sidebar-link-text">{link.label}</span>}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
