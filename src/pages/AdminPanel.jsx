import { Link } from 'react-router-dom';

const adminCards = [
  { to: '/admin/users', title: 'Usuarios', desc: 'Gestionar usuarios del sistema' },
  { to: '/admin/systems', title: 'Sistemas y Módulos', desc: 'Configurar sistemas, módulos y tipos de solicitud' },
  { to: '/admin/departments', title: 'Departamentos', desc: 'Gestionar departamentos de la organización' },
  { to: '/admin/areas', title: 'Áreas', desc: 'Gestionar áreas dentro de cada departamento' },
  { to: '/admin/metrics', title: 'Control y Reportes', desc: 'Tablero ejecutivo, gráficas y reportes PDF' },
];

export default function AdminPanel() {
  return (
    <div>
      <div className="page-header">
        <h1>Panel de Administración</h1>
      </div>
      <div className="admin-cards">
        {adminCards.map((card) => (
          <Link key={card.to} to={card.to} className="admin-card">
            <h3>{card.title}</h3>
            <p>{card.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
