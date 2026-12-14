import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  Search,
  X,
} from 'lucide-react';
import StatusBadge from '../StatusBadge';

const PRIORITY_META = {
  critica: { label: 'Crítica', className: 'report-priority-pill--high' },
  urgente: { label: 'Urgente', className: 'report-priority-pill--high' },
  alta: { label: 'Alta', className: 'report-priority-pill--high' },
  media: { label: 'Media', className: 'report-priority-pill--mid' },
  baja: { label: 'Baja', className: 'report-priority-pill--low' },
};

function formatSystemAndArea(item = {}) {
  const primary = item.systemName
    ? item.moduleName && item.moduleName !== item.systemName
      ? `${item.systemName} (${item.moduleName})`
      : item.systemName
    : item.moduleName || 'General / Servicio Técnico';
  const secondary = item.areaName || 'Sin área asignada';
  return { primary, secondary };
}

function formatDateTime(isoValue, timeZone = 'America/Caracas') {
  if (!isoValue) return '—';
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) return '—';

  try {
    return new Intl.DateTimeFormat('es-VE', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(parsed);
  } catch {
    return parsed.toLocaleString('es-ES');
  }
}

function renderPriorityPill(priority) {
  if (!priority) {
    return <span className="report-num-muted">—</span>;
  }
  const key = String(priority).trim().toLowerCase();
  const meta = PRIORITY_META[key] || {
    label: String(priority),
    className: 'report-priority-pill--neutral',
  };
  return (
    <span className={`report-priority-pill ${meta.className}`}>
      {meta.label}
    </span>
  );
}

function matchesSearch(item, query) {
  if (!query) return true;
  const haystack = [
    item.ticketCode,
    item.requestId ? `#${item.requestId}` : '',
    item.systemName,
    item.moduleName,
    item.areaName,
    item.assignedToName,
    item.createdByName,
    item.status,
    item.priority,
    item.description,
    item.resolutionNote,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return haystack.includes(query);
}

export default function ReportDetailedRequests({
  detailedRequests,
  timeZone = 'America/Caracas',
}) {
  const [completedQuery, setCompletedQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');

  const completedList = useMemo(
    () => detailedRequests?.completed || [],
    [detailedRequests]
  );
  const activeList = useMemo(
    () => detailedRequests?.active || [],
    [detailedRequests]
  );

  const filteredCompleted = useMemo(() => {
    const q = completedQuery.trim().toLowerCase();
    return completedList.filter((item) => matchesSearch(item, q));
  }, [completedList, completedQuery]);

  const filteredActive = useMemo(() => {
    const q = activeQuery.trim().toLowerCase();
    return activeList.filter((item) => matchesSearch(item, q));
  }, [activeList, activeQuery]);

  return (
    <div className="report-detailed-section">
      {/* 1. Solicitudes Atendidas en el Período */}
      <section className="report-card" aria-label="Solicitudes atendidas en el período">
        <div className="report-card-header">
          <div className="report-card-title-group">
            <span className="report-card-icon report-card-icon--completed" aria-hidden="true">
              <CheckCircle2 size={17} />
            </span>
            <h3 className="report-card-title">Solicitudes Atendidas en el Período</h3>
            <span className="report-card-count">{filteredCompleted.length}</span>
          </div>

          {completedList.length > 0 && (
            <div className="report-person-controls">
              <div className="report-search-box">
                <span className="report-search-icon" aria-hidden="true">
                  <Search size={15} />
                </span>
                <input
                  type="text"
                  className="report-search-input"
                  value={completedQuery}
                  onChange={(e) => setCompletedQuery(e.target.value)}
                  placeholder="Filtrar atendidas por código, sistema o responsable..."
                  aria-label="Filtrar solicitudes atendidas"
                />
                {completedQuery && (
                  <button
                    type="button"
                    className="report-search-clear"
                    onClick={() => setCompletedQuery('')}
                    aria-label="Limpiar búsqueda de solicitudes atendidas"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {completedList.length === 0 ? (
          <div className="report-empty">
            <CheckCircle2 size={28} />
            <p>No se finalizaron solicitudes en este período</p>
          </div>
        ) : filteredCompleted.length === 0 ? (
          <div className="report-empty">
            <Search size={26} />
            <p>Ninguna solicitud atendida coincide con la búsqueda aplicada</p>
            <button
              type="button"
              className="report-today-reset"
              onClick={() => setCompletedQuery('')}
            >
              Mostrar todas
            </button>
          </div>
        ) : (
          <div className="report-table-wrap">
            <table className="report-table report-table--detailed">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Sistema / Área</th>
                  <th>Atendido por</th>
                  <th>Solicitud</th>
                  <th>Observación de Cierre</th>
                  <th>Fecha Cierre</th>
                </tr>
              </thead>
              <tbody>
                {filteredCompleted.map((item) => {
                  const sysArea = formatSystemAndArea(item);
                  const codeLabel = item.ticketCode || `#${item.requestId}`;
                  return (
                    <tr key={`completed-${item.requestId}`}>
                      <td className="report-col-code">
                        <Link
                          to={'/requests/' + item.requestId}
                          className="report-ticket-link"
                          title={`Ver detalle de la solicitud ${codeLabel}`}
                        >
                          <span>{codeLabel}</span>
                          <ExternalLink size={12} />
                        </Link>
                      </td>
                      <td>
                        <div className="report-sysarea-cell">
                          <span className="report-sysarea-primary">{sysArea.primary}</span>
                          <span className="report-sysarea-secondary">{sysArea.secondary}</span>
                        </div>
                      </td>
                      <td>
                        <span className={item.assignedToName ? 'report-owner-name' : 'report-num-muted'}>
                          {item.assignedToName || 'Sin asignar'}
                        </span>
                      </td>
                      <td className="report-col-text">
                        <p className="report-detail-clamp" title={item.description || ''}>
                          {item.description || 'Sin descripción registrada'}
                        </p>
                      </td>
                      <td className="report-col-text">
                        <p
                          className={`report-detail-clamp ${item.resolutionNote ? 'report-resolution-note' : 'report-num-muted'}`}
                          title={item.resolutionNote || ''}
                        >
                          {item.resolutionNote || 'Finalizada sin observación adicional'}
                        </p>
                      </td>
                      <td className="report-col-date">
                        {formatDateTime(item.completedAt, timeZone)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. Solicitudes Recibidas / En Gestión Activa */}
      <section className="report-card" aria-label="Solicitudes recibidas o en gestión activa">
        <div className="report-card-header">
          <div className="report-card-title-group">
            <span className="report-card-icon report-card-icon--active" aria-hidden="true">
              <Clock size={17} />
            </span>
            <h3 className="report-card-title">Solicitudes Recibidas / En Gestión Activa</h3>
            <span className="report-card-count">{filteredActive.length}</span>
          </div>

          {activeList.length > 0 && (
            <div className="report-person-controls">
              <div className="report-search-box">
                <span className="report-search-icon" aria-hidden="true">
                  <Search size={15} />
                </span>
                <input
                  type="text"
                  className="report-search-input"
                  value={activeQuery}
                  onChange={(e) => setActiveQuery(e.target.value)}
                  placeholder="Filtrar activas por código, estado o responsable..."
                  aria-label="Filtrar solicitudes en gestión activa"
                />
                {activeQuery && (
                  <button
                    type="button"
                    className="report-search-clear"
                    onClick={() => setActiveQuery('')}
                    aria-label="Limpiar búsqueda de solicitudes activas"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {activeList.length === 0 ? (
          <div className="report-empty">
            <ClipboardList size={28} />
            <p>No hay solicitudes pendientes o en gestión activa en este período</p>
          </div>
        ) : filteredActive.length === 0 ? (
          <div className="report-empty">
            <Search size={26} />
            <p>Ninguna solicitud activa coincide con la búsqueda aplicada</p>
            <button
              type="button"
              className="report-today-reset"
              onClick={() => setActiveQuery('')}
            >
              Mostrar todas
            </button>
          </div>
        ) : (
          <div className="report-table-wrap">
            <table className="report-table report-table--detailed">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Sistema / Área</th>
                  <th>Responsable</th>
                  <th>Estado</th>
                  <th>Prioridad</th>
                  <th>Detalle</th>
                  <th>Fecha Creación</th>
                </tr>
              </thead>
              <tbody>
                {filteredActive.map((item) => {
                  const sysArea = formatSystemAndArea(item);
                  const codeLabel = item.ticketCode || `#${item.requestId}`;
                  return (
                    <tr key={`active-${item.requestId}`}>
                      <td className="report-col-code">
                        <Link
                          to={'/requests/' + item.requestId}
                          className="report-ticket-link"
                          title={`Ver detalle de la solicitud ${codeLabel}`}
                        >
                          <span>{codeLabel}</span>
                          <ExternalLink size={12} />
                        </Link>
                      </td>
                      <td>
                        <div className="report-sysarea-cell">
                          <span className="report-sysarea-primary">{sysArea.primary}</span>
                          <span className="report-sysarea-secondary">{sysArea.secondary}</span>
                        </div>
                      </td>
                      <td>
                        <span className={item.assignedToName ? 'report-owner-name' : 'report-num-muted'}>
                          {item.assignedToName || 'Sin asignar'}
                        </span>
                      </td>
                      <td className="report-col-nowrap">
                        <StatusBadge status={item.status} />
                      </td>
                      <td className="report-col-nowrap">
                        {renderPriorityPill(item.priority)}
                      </td>
                      <td className="report-col-text">
                        <p className="report-detail-clamp" title={item.description || ''}>
                          {item.description || 'Sin descripción registrada'}
                        </p>
                      </td>
                      <td className="report-col-date">
                        {formatDateTime(item.createdAt, timeZone)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
