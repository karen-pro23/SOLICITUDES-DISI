import {
  Calendar,
  FileDown,
  Filter,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  RotateCcw,
  X,
} from 'lucide-react';

const PERIOD_OPTIONS = [
  { value: 'day', label: 'Hoy' },
  { value: 'week', label: 'Semanal' },
  { value: 'month', label: 'Mensual' },
];

const MONTH_OPTIONS = [
  { value: '01', label: 'Enero' },
  { value: '02', label: 'Febrero' },
  { value: '03', label: 'Marzo' },
  { value: '04', label: 'Abril' },
  { value: '05', label: 'Mayo' },
  { value: '06', label: 'Junio' },
  { value: '07', label: 'Julio' },
  { value: '08', label: 'Agosto' },
  { value: '09', label: 'Septiembre' },
  { value: '10', label: 'Octubre' },
  { value: '11', label: 'Noviembre' },
  { value: '12', label: 'Diciembre' },
];

export default function ReportToolbar({
  period,
  date,
  todayDate,
  areaId,
  systemId,
  meta,
  filterOptions,
  loading,
  downloadingPdf,
  canManageDelivery = false,
  onPeriodChange,
  onDateChange,
  onResetToday,
  onAreaChange,
  onSystemChange,
  onClearFilters,
  onDownloadExecutivePdf,
  onOpenWhatsapp,
  onOpenDelivery,
}) {
  const appliedFilters = meta?.appliedFilters || {};
  const lockedArea = Boolean(appliedFilters.lockedArea);
  const lockedServiceTicket = Boolean(appliedFilters.lockedServiceTicket);
  const areas = filterOptions?.areas || [];
  const systems = filterOptions?.systems || [];

  const fallbackYmd = todayDate && /^\d{4}-\d{2}-\d{2}$/.test(todayDate)
    ? todayDate
    : new Date().toISOString().slice(0, 10);
  const activeYmd = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : fallbackYmd;
  const [selectedYear, selectedMonth] = activeYmd.split('-');

  const currentYear = Number(fallbackYmd.slice(0, 4));
  const selectedYearNum = Number(selectedYear);
  const minYear = Math.min(currentYear - 4, selectedYearNum);
  const maxYear = Math.max(currentYear + 1, selectedYearNum);
  const yearOptions = [];
  for (let y = maxYear; y >= minYear; y -= 1) {
    yearOptions.push(String(y));
  }

  const showTodayReset = period === 'day' && date && todayDate && date !== todayDate;
  const hasOptionalFilters = (!lockedArea && Boolean(areaId)) || (!lockedServiceTicket && Boolean(systemId));

  const handleMonthSelectChange = (event) => {
    const nextMonth = event.target.value;
    if (/^(0[1-9]|1[0-2])$/.test(nextMonth)) {
      onDateChange(`${selectedYear}-${nextMonth}-01`);
    }
  };

  const handleYearSelectChange = (event) => {
    const nextYear = event.target.value;
    if (/^\d{4}$/.test(nextYear)) {
      onDateChange(`${nextYear}-${selectedMonth}-01`);
    }
  };

  return (
    <section className="report-toolbar" aria-label="Controles del reporte">
      <div className="report-toolbar-row">
        <div className="report-toolbar-group">
          <div className="report-period-segment" role="group" aria-label="Período del reporte">
            {PERIOD_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`report-period-btn ${period === option.value ? 'active' : ''}`}
                onClick={() => onPeriodChange(option.value)}
                aria-pressed={period === option.value}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="report-date-control">
            {period === 'month' ? (
              <div className="report-month-picker" role="group" aria-label="Seleccionar mes y año del reporte">
                <div className="report-input-wrap report-month-wrap">
                  <span className="report-input-icon" aria-hidden="true">
                    <Calendar size={16} />
                  </span>
                  <select
                    className="report-select report-month-select"
                    value={selectedMonth}
                    onChange={handleMonthSelectChange}
                    aria-label="Seleccionar mes del reporte"
                  >
                    {MONTH_OPTIONS.map((month) => (
                      <option key={month.value} value={month.value}>
                        {month.label}
                      </option>
                    ))}
                  </select>
                </div>
                <select
                  className="report-select report-year-select"
                  value={selectedYear}
                  onChange={handleYearSelectChange}
                  aria-label="Seleccionar año del reporte"
                >
                  {yearOptions.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="report-input-wrap">
                <span className="report-input-icon" aria-hidden="true">
                  <Calendar size={16} />
                </span>
                <input
                  type="date"
                  className="report-date-input"
                  value={date}
                  onChange={(e) => e.target.value && onDateChange(e.target.value)}
                  aria-label={
                    period === 'week'
                      ? 'Seleccionar una fecha de la semana'
                      : 'Seleccionar fecha del reporte'
                  }
                />
              </div>
            )}

            {showTodayReset && (
              <button
                type="button"
                className="report-today-reset"
                onClick={onResetToday}
                title="Volver a la fecha actual"
              >
                <RotateCcw size={14} />
                <span>Hoy</span>
              </button>
            )}

            {period === 'week' && meta?.periodLabel && (
              <span className="report-week-range-chip" title="Rango semanal (Lunes a Domingo)">
                {meta.periodLabel}
              </span>
            )}
          </div>
        </div>

        <div className="report-toolbar-actions">
          {typeof onOpenWhatsapp === 'function' && (
            <button
              type="button"
              className="report-action-btn report-action-btn--whatsapp"
              onClick={onOpenWhatsapp}
              disabled={loading && !meta}
              title="Generar y compartir resumen ejecutivo por WhatsApp"
            >
              <MessageCircle size={17} />
              <span>WhatsApp</span>
            </button>
          )}

          {canManageDelivery && typeof onOpenDelivery === 'function' && (
            <button
              type="button"
              className="report-action-btn report-action-btn--delivery"
              onClick={onOpenDelivery}
              disabled={loading && !meta}
              title="Probar envío por correo o configurar programación automática"
            >
              <Mail size={17} />
              <span>Correo / Automático</span>
            </button>
          )}

          <button
            type="button"
            className="report-pdf-cta"
            onClick={onDownloadExecutivePdf}
            disabled={downloadingPdf || (loading && !meta)}
          >
            {downloadingPdf ? (
              <>
                <Loader2 size={17} className="spin-icon" />
                <span>Generando PDF...</span>
              </>
            ) : (
              <>
                <FileDown size={17} />
                <span>Descargar PDF Ejecutivo</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="report-toolbar-filters">
        <span className="report-filter-label">
          <Filter size={14} />
          <span>Filtros</span>
        </span>

        {lockedArea ? (
          <div
            className="report-scope-lock"
            title="Alcance asignado según su rol de Jefatura de Área"
          >
            <Lock size={14} />
            <span>Área: {appliedFilters.areaName || 'Área asignada'}</span>
          </div>
        ) : (
          <div className="report-filter-field">
            <select
              className="report-select"
              value={areaId}
              onChange={(e) => onAreaChange(e.target.value)}
              aria-label="Filtrar por área"
            >
              <option value="">Todas las áreas</option>
              {areas.map((area) => (
                <option key={area.areaId} value={String(area.areaId)}>
                  {area.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {lockedServiceTicket ? (
          <div
            className="report-scope-lock report-scope-lock--muted"
            title="Las solicitudes de Servicio Técnico no están asociadas a un sistema específico"
          >
            <Lock size={14} />
            <span>Sistema: No aplica (Servicio Técnico)</span>
          </div>
        ) : (
          <div className="report-filter-field">
            <select
              className="report-select"
              value={systemId}
              onChange={(e) => onSystemChange(e.target.value)}
              aria-label="Filtrar por sistema"
            >
              <option value="">Todos los sistemas</option>
              {systems.map((sys) => (
                <option key={sys.systemId} value={String(sys.systemId)}>
                  {sys.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {lockedServiceTicket && (
          <div
            className="report-scope-lock"
            title="Alcance asignado según su rol de Jefatura de Servicio Técnico"
          >
            <Lock size={14} />
            <span>Ámbito: {appliedFilters.requestTypeName || 'Servicio Técnico'}</span>
          </div>
        )}

        {hasOptionalFilters && (
          <button
            type="button"
            className="report-clear-btn"
            onClick={onClearFilters}
          >
            <X size={14} />
            <span>Limpiar filtros</span>
          </button>
        )}
      </div>
    </section>
  );
}
