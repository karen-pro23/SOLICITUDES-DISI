import {
  CheckCircle2,
  Clock,
  Inbox,
  TrendingUp,
  XCircle,
} from 'lucide-react';

const PENDING_STATUS_ITEMS = [
  { key: 'PENDIENTE', label: 'Pendiente', className: 'report-status-pill--pendiente' },
  { key: 'ASIGNADA', label: 'Asignada', className: 'report-status-pill--asignada' },
  { key: 'EN_PROCESO', label: 'En Proceso', className: 'report-status-pill--en-proceso' },
  { key: 'EN_PRUEBAS', label: 'En Pruebas', className: 'report-status-pill--en-pruebas' },
];

export default function ReportKpiCards({ kpis, pendingByStatus, meta }) {
  const safeKpis = {
    received: kpis?.received ?? 0,
    completed: kpis?.completed ?? 0,
    pending: kpis?.pending ?? 0,
    rejected: kpis?.rejected ?? 0,
    resolutionRate: kpis?.resolutionRate ?? 0,
  };

  const safePending = {
    PENDIENTE: pendingByStatus?.PENDIENTE ?? 0,
    ASIGNADA: pendingByStatus?.ASIGNADA ?? 0,
    EN_PROCESO: pendingByStatus?.EN_PROCESO ?? 0,
    EN_PRUEBAS: pendingByStatus?.EN_PRUEBAS ?? 0,
  };

  const appliedFilters = meta?.appliedFilters || {};

  return (
    <section className="report-kpi-section" aria-label="Indicadores ejecutivos del período">
      {meta && (
        <div className="report-period-banner">
          <div className="report-period-badge-group">
            <span className="report-period-type-pill">{meta.periodTypeLabel}</span>
            <span className="report-period-text">{meta.periodLabel}</span>
          </div>

          {(appliedFilters.areaName || appliedFilters.systemName || appliedFilters.moduleName || appliedFilters.requestTypeName) && (
            <div className="report-active-filter-chips">
              {appliedFilters.areaName && (
                <span className="report-filter-chip">Área: {appliedFilters.areaName}</span>
              )}
              {appliedFilters.systemName && (
                <span className="report-filter-chip">Sistema: {appliedFilters.systemName}</span>
              )}
              {appliedFilters.moduleName && (
                <span className="report-filter-chip">Módulo: {appliedFilters.moduleName}</span>
              )}
              {appliedFilters.requestTypeName && (
                <span className="report-filter-chip">Tipo: {appliedFilters.requestTypeName}</span>
              )}
            </div>
          )}
        </div>
      )}

      <div className="report-kpi-grid">
        <article className="report-kpi-card report-kpi-card--received">
          <div className="report-kpi-top">
            <span className="report-kpi-label">Recibidas</span>
            <span className="report-kpi-icon" aria-hidden="true">
              <Inbox size={18} />
            </span>
          </div>
          <div className="report-kpi-value">{safeKpis.received}</div>
          <div className="report-kpi-meta">
            <span className="report-kpi-sublabel">Solicitudes registradas en el período</span>
          </div>
        </article>

        <article className="report-kpi-card report-kpi-card--completed">
          <div className="report-kpi-top">
            <span className="report-kpi-label">Atendidas (Finalizadas)</span>
            <span className="report-kpi-icon" aria-hidden="true">
              <CheckCircle2 size={18} />
            </span>
          </div>
          <div className="report-kpi-value">{safeKpis.completed}</div>
          <div className="report-kpi-meta">
            <span className="report-rate-badge">
              <TrendingUp size={13} />
              <span>Tasa de resolución: {safeKpis.resolutionRate}%</span>
            </span>
          </div>
        </article>

        <article className="report-kpi-card report-kpi-card--pending">
          <div className="report-kpi-top">
            <span className="report-kpi-label">Pendientes por finalizar</span>
            <span className="report-kpi-icon" aria-hidden="true">
              <Clock size={18} />
            </span>
          </div>
          <div className="report-kpi-value">{safeKpis.pending}</div>
          <div className="report-kpi-meta">
            <div className="report-pending-pills">
              {PENDING_STATUS_ITEMS.map((item) => (
                <span
                  key={item.key}
                  className={`report-status-pill ${item.className}`}
                >
                  {item.label}: {safePending[item.key]}
                </span>
              ))}
            </div>
          </div>
        </article>

        <article className="report-kpi-card report-kpi-card--rejected">
          <div className="report-kpi-top">
            <span className="report-kpi-label">Rechazadas</span>
            <span className="report-kpi-icon" aria-hidden="true">
              <XCircle size={18} />
            </span>
          </div>
          <div className="report-kpi-value">{safeKpis.rejected}</div>
          <div className="report-kpi-meta">
            <span className="report-kpi-sublabel">Solicitudes rechazadas en el período</span>
          </div>
        </article>
      </div>
    </section>
  );
}
