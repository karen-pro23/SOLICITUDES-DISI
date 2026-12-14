import { useMemo, useState } from 'react';
import {
  BarChart3,
  Building2,
  Layers,
  PieChart as PieChartIcon,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';

const STATUS_DEFINITIONS = [
  { key: 'completed', label: 'Atendidas', color: '#4E7E32', darkColor: '#6DA844' },
  { key: 'PENDIENTE', label: 'Pendiente', color: '#D97706', darkColor: '#F59E0B' },
  { key: 'ASIGNADA', label: 'Asignada', color: '#84B854', darkColor: '#95C965' },
  { key: 'EN_PROCESO', label: 'En Proceso', color: '#5C9640', darkColor: '#56B368' },
  { key: 'EN_PRUEBAS', label: 'En Pruebas', color: '#A3C972', darkColor: '#B5DC82' },
  { key: 'rejected', label: 'Rechazadas', color: '#DC2626', darkColor: '#F87171' },
];

function computeNiceAxis(maxValue) {
  if (!maxValue || maxValue <= 0) {
    return { niceMax: 4, ticks: [0, 1, 2, 3, 4] };
  }

  const targetSteps = 4;
  const roughStep = maxValue / targetSteps;
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const normalized = roughStep / magnitude;

  let niceNormalized = 1;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 5) niceNormalized = 5;
  else niceNormalized = 10;

  const step = Math.max(1, Math.ceil(niceNormalized * magnitude));
  const niceMax = Math.ceil(maxValue / step) * step;

  const ticks = [];
  for (let val = 0; val <= niceMax; val += step) {
    ticks.push(val);
  }
  return { niceMax, ticks };
}

function computePercent(part, total) {
  const numPart = Number(part) || 0;
  const numTotal = Number(total) || 0;
  if (numTotal <= 0) return 0;
  return Math.round((numPart / numTotal) * 100);
}

function computeAttentionRate(received, completed) {
  const rec = Number(received) || 0;
  const comp = Number(completed) || 0;
  if (rec > 0) return Math.round((comp / rec) * 100);
  return comp > 0 ? 100 : 0;
}

function getTimelineSubtitle(period) {
  if (period === 'day') return 'Recibidas vs. atendidas por franja horaria (4 h)';
  if (period === 'week') return 'Recibidas vs. atendidas de Lunes a Domingo';
  if (period === 'month') return 'Recibidas vs. atendidas día por día';
  return 'Evolución de solicitudes en el período';
}

function shouldShowBucketTick(index, total) {
  if (total <= 12) return true;
  if (index === 0 || index === total - 1) return true;
  if (index === total - 2) return false;
  return (index + 1) % 3 === 0;
}

function AttentionFlowChart({ timeline = [], period }) {
  const { isDark } = useTheme();
  const [hoveredIndex, setHoveredIndex] = useState(null);

  const hasActivity = useMemo(
    () => timeline.some((b) => (Number(b.received) || 0) > 0 || (Number(b.completed) || 0) > 0),
    [timeline]
  );

  const { niceMax, ticks } = useMemo(() => {
    const maxVal = timeline.reduce(
      (max, b) => Math.max(max, Number(b.received) || 0, Number(b.completed) || 0),
      0
    );
    return computeNiceAxis(maxVal);
  }, [timeline]);

  const activeBucket =
    hoveredIndex !== null && timeline[hoveredIndex] ? timeline[hoveredIndex] : null;

  const svgWidth = 640;
  const svgHeight = 242;
  const pad = { top: 22, right: 16, bottom: 32, left: 38 };
  const plotWidth = svgWidth - pad.left - pad.right;
  const plotHeight = svgHeight - pad.top - pad.bottom;

  const bucketCount = timeline.length;
  const slotWidth = bucketCount > 0 ? plotWidth / bucketCount : plotWidth;
  const isDense = bucketCount > 14;
  const groupPad = isDense ? Math.max(1.5, slotWidth * 0.14) : Math.min(14, slotWidth * 0.22);
  const innerGap = isDense ? 1.2 : 4;
  const usableGroupWidth = Math.max(4, slotWidth - groupPad * 2);
  const barWidth = Math.max(2, Math.min(22, (usableGroupWidth - innerGap) / 2));
  const barsTotalWidth = barWidth * 2 + innerGap;

  const tooltipLeftPct =
    hoveredIndex !== null && bucketCount > 0
      ? Math.min(84, Math.max(16, ((pad.left + (hoveredIndex + 0.5) * slotWidth) / svgWidth) * 100))
      : 50;

  return (
    <article className="report-card report-chart-card report-chart-card--flow" aria-label="Flujo de Atención">
      <div className="report-card-header report-chart-header">
        <div className="report-card-title-group">
          <span className="report-card-icon report-card-icon--pistachio" aria-hidden="true">
            <BarChart3 size={17} />
          </span>
          <div>
            <h3 className="report-card-title">Flujo de Atención</h3>
            <p className="report-chart-subtitle">{getTimelineSubtitle(period)}</p>
          </div>
        </div>

        <div className="report-chart-legend-inline" aria-label="Leyenda del flujo">
          <span className="report-chart-legend-chip">
            <span className="report-chart-swatch report-chart-swatch--received" />
            <span>Recibidas</span>
          </span>
          <span className="report-chart-legend-chip">
            <span className="report-chart-swatch report-chart-swatch--completed" />
            <span>Atendidas</span>
          </span>
        </div>
      </div>

      <div className="report-chart-body">
        {!hasActivity ? (
          <div className="report-chart-empty" role="status">
            <svg
              width="72"
              height="48"
              viewBox="0 0 72 48"
              fill="none"
              aria-hidden="true"
              className="report-chart-empty-svg"
            >
              <line x1="6" y1="42" x2="66" y2="42" stroke="var(--color-primary-border, #D4EBB4)" strokeWidth="2" strokeLinecap="round" />
              <rect x="14" y="26" width="8" height="14" rx="2.5" fill="var(--color-primary-border, #D4EBB4)" />
              <rect x="26" y="18" width="8" height="22" rx="2.5" fill="var(--color-primary-lightest, #E8F5D6)" />
              <rect x="38" y="22" width="8" height="18" rx="2.5" fill="var(--color-primary-border, #D4EBB4)" />
              <rect x="50" y="14" width="8" height="26" rx="2.5" fill="var(--color-primary-lightest, #E8F5D6)" />
            </svg>
            <p className="report-chart-empty-title">Sin movimiento registrado en este período</p>
            <span className="report-chart-empty-hint">
              Cambie el período o los filtros para visualizar la evolución de solicitudes.
            </span>
          </div>
        ) : (
          <div
            className="report-flow-canvas"
            onMouseLeave={() => setHoveredIndex(null)}
          >
            <div className="report-flow-detail-bar" aria-live="polite">
              {activeBucket ? (
                <>
                  <span className="report-flow-detail-label">{activeBucket.fullLabel}</span>
                  <div className="report-flow-detail-metrics">
                    <span className="report-flow-metric report-flow-metric--received">
                      Recibidas: <strong>{activeBucket.received}</strong>
                    </span>
                    <span className="report-flow-metric report-flow-metric--completed">
                      Atendidas: <strong>{activeBucket.completed}</strong>
                    </span>
                    <span className="report-flow-metric report-flow-metric--rate">
                      Atención:{' '}
                      <strong>
                        {computeAttentionRate(activeBucket.received, activeBucket.completed)}%
                      </strong>
                    </span>
                  </div>
                </>
              ) : (
                <span className="report-flow-detail-hint">
                  Pase el cursor sobre cualquier columna para inspeccionar el detalle diario
                </span>
              )}
            </div>

            <div className="report-svg-stage">
              {activeBucket && (
                <div
                  className="report-flow-tooltip"
                  style={{ left: `${tooltipLeftPct}%` }}
                  role="tooltip"
                >
                  <div className="report-flow-tooltip-title">{activeBucket.fullLabel}</div>
                  <div className="report-flow-tooltip-row">
                    <span className="report-chart-swatch report-chart-swatch--received" />
                    <span>Recibidas</span>
                    <strong>{activeBucket.received}</strong>
                  </div>
                  <div className="report-flow-tooltip-row">
                    <span className="report-chart-swatch report-chart-swatch--completed" />
                    <span>Atendidas</span>
                    <strong>{activeBucket.completed}</strong>
                  </div>
                  <div className="report-flow-tooltip-divider" />
                  <div className="report-flow-tooltip-row report-flow-tooltip-row--accent">
                    <span>% de atención</span>
                    <strong>
                      {computeAttentionRate(activeBucket.received, activeBucket.completed)}%
                    </strong>
                  </div>
                </div>
              )}

              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="report-flow-svg"
                role="img"
                aria-label="Gráfica de barras agrupadas de solicitudes recibidas versus atendidas"
              >
                {/* Horizontal gridlines and Y-axis ticks */}
                {ticks.map((tick) => {
                  const y = pad.top + plotHeight - (tick / niceMax) * plotHeight;
                  return (
                    <g key={`y-${tick}`}>
                      <line
                        x1={pad.left}
                        x2={svgWidth - pad.right}
                        y1={y}
                        y2={y}
                        stroke={tick === 0 ? 'var(--chart-axis, #CBD5E1)' : 'var(--chart-grid, #E2E8F0)'}
                        strokeWidth={tick === 0 ? 1.2 : 1}
                        strokeDasharray={tick === 0 ? undefined : '3 4'}
                      />
                      <text
                        x={pad.left - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="report-axis-text"
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {/* Grouped bar columns */}
                {timeline.map((bucket, idx) => {
                  const slotX = pad.left + idx * slotWidth;
                  const groupX = slotX + (slotWidth - barsTotalWidth) / 2;

                  const recVal = Number(bucket.received) || 0;
                  const compVal = Number(bucket.completed) || 0;

                  const recHeight = recVal > 0 ? Math.max(3, (recVal / niceMax) * plotHeight) : 0;
                  const compHeight = compVal > 0 ? Math.max(3, (compVal / niceMax) * plotHeight) : 0;

                  const recY = pad.top + plotHeight - recHeight;
                  const compY = pad.top + plotHeight - compHeight;

                  const isHovered = hoveredIndex === idx;
                  const isDimmed = hoveredIndex !== null && !isHovered;
                  const showTick = shouldShowBucketTick(idx, bucketCount);
                  const showValues = (!isDense || isHovered) && (recVal > 0 || compVal > 0);
                  const barRadius = isDense ? 1.8 : 3.5;

                  return (
                    <g
                      key={bucket.key}
                      className={`report-flow-col ${isHovered ? 'is-hovered' : ''} ${isDimmed ? 'is-dimmed' : ''}`}
                      tabIndex={0}
                      role="button"
                      aria-label={`${bucket.fullLabel}: ${recVal} recibidas, ${compVal} atendidas, ${computeAttentionRate(recVal, compVal)}% de atención`}
                      onMouseEnter={() => setHoveredIndex(idx)}
                      onFocus={() => setHoveredIndex(idx)}
                      onBlur={() => setHoveredIndex(null)}
                      onClick={() => setHoveredIndex((prev) => (prev === idx ? null : idx))}
                    >
                      {/* Full-height hover hit zone */}
                      <rect
                        x={slotX}
                        y={pad.top - 6}
                        width={slotWidth}
                        height={plotHeight + 10}
                        rx={6}
                        fill={isHovered ? 'var(--chart-hover-bg, rgba(78, 126, 50, 0.08))' : 'transparent'}
                      />

                      {/* Received bar */}
                      {recHeight > 0 && (
                        <rect
                          x={groupX}
                          y={recY}
                          width={barWidth}
                          height={recHeight}
                          rx={barRadius}
                          fill={isDark ? '#A3D872' : '#95C965'}
                          stroke={isDark ? '#B5DC82' : '#6FA14B'}
                          strokeWidth={1}
                          className="report-flow-bar"
                        />
                      )}

                      {/* Completed bar */}
                      {compHeight > 0 && (
                        <rect
                          x={groupX + barWidth + innerGap}
                          y={compY}
                          width={barWidth}
                          height={compHeight}
                          rx={barRadius}
                          fill={isDark ? '#6DA844' : '#4E7E32'}
                          className="report-flow-bar"
                        />
                      )}

                      {/* Direct numeric callouts for sparse charts or hovered monthly column */}
                      {showValues && recVal > 0 && (
                        <text
                          x={groupX + barWidth / 2}
                          y={recY - 5}
                          textAnchor="middle"
                          className="report-bar-value report-bar-value--received"
                        >
                          {recVal}
                        </text>
                      )}
                      {showValues && compVal > 0 && (
                        <text
                          x={groupX + barWidth + innerGap + barWidth / 2}
                          y={compY - 5}
                          textAnchor="middle"
                          className="report-bar-value report-bar-value--green"
                        >
                          {compVal}
                        </text>
                      )}

                      {/* X-axis tick label */}
                      {(showTick || isHovered) && (
                        <text
                          x={slotX + slotWidth / 2}
                          y={svgHeight - 10}
                          textAnchor="middle"
                          className={`report-axis-text report-axis-text--x ${isHovered ? 'is-active' : ''}`}
                        >
                          {bucket.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

function StatusDistributionChart({ kpis = {}, pendingByStatus = {} }) {
  const { isDark } = useTheme();
  const [hoveredKey, setHoveredKey] = useState(null);

  const segments = useMemo(() => {
    const rawValues = {
      completed: Number(kpis?.completed) || 0,
      PENDIENTE: Number(pendingByStatus?.PENDIENTE) || 0,
      ASIGNADA: Number(pendingByStatus?.ASIGNADA) || 0,
      EN_PROCESO: Number(pendingByStatus?.EN_PROCESO) || 0,
      EN_PRUEBAS: Number(pendingByStatus?.EN_PRUEBAS) || 0,
      rejected: Number(kpis?.rejected) || 0,
    };

    const total = Object.values(rawValues).reduce((sum, val) => sum + val, 0);

    return STATUS_DEFINITIONS.map((def) => {
      const value = rawValues[def.key] || 0;
      return {
        ...def,
        color: isDark ? def.darkColor : def.color,
        value,
        percent: computePercent(value, total),
      };
    });
  }, [kpis, pendingByStatus, isDark]);

  const totalCount = useMemo(
    () => segments.reduce((sum, seg) => sum + seg.value, 0),
    [segments]
  );

  const radius = 68;
  const circumference = 2 * Math.PI * radius;

  const arcSegments = useMemo(() => {
    const nonZero = segments.filter((seg) => seg.value > 0);
    if (nonZero.length === 0 || totalCount === 0) return [];

    const gap = nonZero.length > 1 ? 2.6 : 0;
    let accumulated = 0;

    return nonZero.map((seg) => {
      const rawLength = (seg.value / totalCount) * circumference;
      const drawLength = Math.max(3, rawLength - gap);
      const dashOffset = -accumulated;
      accumulated += rawLength;

      return {
        ...seg,
        dashArray: `${drawLength.toFixed(2)} ${(circumference - drawLength).toFixed(2)}`,
        dashOffset: dashOffset.toFixed(2),
      };
    });
  }, [segments, totalCount, circumference]);

  const activeSegment = hoveredKey
    ? segments.find((seg) => seg.key === hoveredKey) || null
    : null;

  return (
    <article
      className="report-card report-chart-card report-chart-card--donut"
      aria-label="Distribución por Estado"
    >
      <div className="report-card-header report-chart-header">
        <div className="report-card-title-group">
          <span className="report-card-icon report-card-icon--pistachio" aria-hidden="true">
            <PieChartIcon size={17} />
          </span>
          <div>
            <h3 className="report-card-title">Distribución por Estado</h3>
            <p className="report-chart-subtitle">Proporción por etapa operativa</p>
          </div>
        </div>
      </div>

      <div className="report-chart-body report-donut-layout">
        <div
          className="report-donut-stage"
          onMouseLeave={() => setHoveredKey(null)}
        >
          <svg
            viewBox="0 0 190 190"
            className="report-donut-svg"
            role="img"
            aria-label={`Distribución por estado de ${totalCount} solicitudes`}
          >
            {/* Track ring */}
            <circle
              cx="95"
              cy="95"
              r={radius}
              fill="none"
              stroke="var(--chart-donut-track, #EDF6E1)"
              strokeWidth="22"
            />

            {/* Status arc slices */}
            <g transform="rotate(-90 95 95)">
              {arcSegments.map((seg) => {
                const isHovered = hoveredKey === seg.key;
                const isDimmed = hoveredKey !== null && !isHovered;
                return (
                  <circle
                    key={seg.key}
                    cx="95"
                    cy="95"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={isHovered ? 26 : 22}
                    strokeDasharray={seg.dashArray}
                    strokeDashoffset={seg.dashOffset}
                    strokeLinecap="butt"
                    className={`report-donut-slice ${isHovered ? 'is-hovered' : ''} ${isDimmed ? 'is-dimmed' : ''}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`${seg.label}: ${seg.value} (${seg.percent}%)`}
                    onMouseEnter={() => setHoveredKey(seg.key)}
                    onFocus={() => setHoveredKey(seg.key)}
                    onBlur={() => setHoveredKey(null)}
                    onClick={() => setHoveredKey((prev) => (prev === seg.key ? null : seg.key))}
                  />
                );
              })}
            </g>
          </svg>

          <div className="report-donut-center" aria-live="polite">
            {activeSegment ? (
              <>
                <span
                  className="report-donut-center-value"
                  style={{ color: activeSegment.color }}
                >
                  {activeSegment.percent}%
                </span>
                <span className="report-donut-center-label">{activeSegment.label}</span>
                <span className="report-donut-center-sub">
                  {activeSegment.value} {activeSegment.value === 1 ? 'solicitud' : 'solicitudes'}
                </span>
              </>
            ) : (
              <>
                <span className="report-donut-center-value">{totalCount}</span>
                <span className="report-donut-center-label">
                  {totalCount === 0 ? 'Sin datos' : 'Solicitudes'}
                </span>
              </>
            )}
          </div>
        </div>

        <ul className="report-donut-legend" aria-label="Detalle de estados">
          {segments.map((seg) => {
            const isHovered = hoveredKey === seg.key;
            const isDimmed = hoveredKey !== null && !isHovered;
            return (
              <li key={seg.key}>
                <button
                  type="button"
                  className={`report-donut-legend-row ${isHovered ? 'is-hovered' : ''} ${isDimmed ? 'is-dimmed' : ''}`}
                  onMouseEnter={() => setHoveredKey(seg.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  onFocus={() => setHoveredKey(seg.key)}
                  onBlur={() => setHoveredKey(null)}
                  onClick={() => setHoveredKey((prev) => (prev === seg.key ? null : seg.key))}
                >
                  <span
                    className="report-donut-dot"
                    style={{ backgroundColor: seg.color }}
                    aria-hidden="true"
                  />
                  <span className="report-donut-legend-name">{seg.label}</span>
                  <span className="report-donut-legend-nums">
                    <strong>{seg.value}</strong>
                    <span className="report-donut-legend-pct">{seg.percent}%</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </article>
  );
}

function EntityParticipationChart({ bySystem = [], byArea = [] }) {
  const [mode, setMode] = useState('system');
  const [hoveredId, setHoveredId] = useState(null);

  const sourceRows = mode === 'system' ? bySystem : byArea;
  const idKey = mode === 'system' ? 'systemId' : 'areaId';

  const { items, totalVolume, maxScale } = useMemo(() => {
    const enriched = sourceRows.map((row, idx) => {
      const received = Number(row.received) || 0;
      const completed = Number(row.completed) || 0;
      const pending = Number(row.pending) || 0;
      const rejected = Number(row.rejected) || 0;
      const volume = received + pending + completed;
      const activeTotal = completed + pending;
      const key =
        row[idKey] !== null && row[idKey] !== undefined
          ? `${mode}-${row[idKey]}`
          : `${mode}-fallback-${idx}`;

      return {
        key,
        name: row.name,
        received,
        completed,
        pending,
        rejected,
        volume,
        activeTotal,
        progressPct:
          activeTotal > 0 ? Math.round((completed / activeTotal) * 100) : completed > 0 ? 100 : 0,
      };
    });

    enriched.sort((a, b) => {
      if (b.volume !== a.volume) return b.volume - a.volume;
      if (b.completed !== a.completed) return b.completed - a.completed;
      return String(a.name).localeCompare(String(b.name), 'es');
    });

    const total = enriched.reduce((sum, item) => sum + item.volume, 0);
    const top8 = enriched.slice(0, 8).map((item) => ({
      ...item,
      sharePct: computePercent(item.volume, total),
    }));

    const maxBar = top8.reduce(
      (max, item) => Math.max(max, item.completed + item.pending, item.received),
      1
    );

    return { items: top8, totalVolume: total, maxScale: maxBar };
  }, [sourceRows, idKey, mode]);

  const hoveredItem = hoveredId ? items.find((item) => item.key === hoveredId) || null : null;

  const handleModeChange = (nextMode) => {
    setMode(nextMode);
    setHoveredId(null);
  };

  return (
    <article
      className="report-card report-chart-card report-chart-card--participation"
      aria-label="Participación por Sistema y Área"
    >
      <div className="report-card-header report-chart-header">
        <div className="report-card-title-group">
          <span className="report-card-icon report-card-icon--pistachio" aria-hidden="true">
            {mode === 'system' ? <Layers size={17} /> : <Building2 size={17} />}
          </span>
          <div>
            <h3 className="report-card-title">
              Participación {mode === 'system' ? 'por Sistema' : 'por Área'}
            </h3>
            <p className="report-chart-subtitle">
              Top 8 por volumen operativo ({totalVolume} movimientos acumulados)
            </p>
          </div>
        </div>

        <div className="report-participation-controls">
          <div className="report-chart-legend-inline" aria-hidden="true">
            <span className="report-chart-legend-chip">
              <span className="report-chart-swatch report-chart-swatch--completed" />
              <span>Atendidas</span>
            </span>
            <span className="report-chart-legend-chip">
              <span className="report-chart-swatch report-chart-swatch--pending" />
              <span>Pendientes</span>
            </span>
          </div>

          <div className="report-pill-toggle" role="tablist" aria-label="Agrupar participación">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'system'}
              className={`report-pill-toggle-btn ${mode === 'system' ? 'active' : ''}`}
              onClick={() => handleModeChange('system')}
            >
              Por Sistema
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'area'}
              className={`report-pill-toggle-btn ${mode === 'area' ? 'active' : ''}`}
              onClick={() => handleModeChange('area')}
            >
              Por Área
            </button>
          </div>
        </div>
      </div>

      <div className="report-chart-body">
        {items.length === 0 ? (
          <div className="report-chart-empty" role="status">
            <p className="report-chart-empty-title">Sin movimiento registrado en este período</p>
            <span className="report-chart-empty-hint">
              No hay solicitudes agrupadas {mode === 'system' ? 'por sistema' : 'por área'} para mostrar.
            </span>
          </div>
        ) : (
          <div
            className="report-hbar-container"
            onMouseLeave={() => setHoveredId(null)}
          >
            <div className="report-hbar-detail-bar" aria-live="polite">
              {hoveredItem ? (
                <>
                  <span className="report-flow-detail-label">{hoveredItem.name}</span>
                  <div className="report-flow-detail-metrics">
                    <span className="report-flow-metric report-flow-metric--received">
                      Recibidas: <strong>{hoveredItem.received}</strong>
                    </span>
                    <span className="report-flow-metric report-flow-metric--completed">
                      Atendidas: <strong>{hoveredItem.completed}</strong>
                    </span>
                    <span className="report-flow-metric report-flow-metric--pending">
                      Pendientes: <strong>{hoveredItem.pending}</strong>
                    </span>
                    <span className="report-flow-metric report-flow-metric--rate">
                      Participación: <strong>{hoveredItem.sharePct}%</strong>
                    </span>
                    <span className="report-flow-metric">
                      Avance: <strong>{hoveredItem.progressPct}%</strong>
                    </span>
                  </div>
                </>
              ) : (
                <span className="report-flow-detail-hint">
                  Seleccione o pase el cursor sobre una fila para ver el detalle completo de recibidas, atendidas y pendientes
                </span>
              )}
            </div>

            <div className="report-hbar-list">
              {items.map((item) => {
                const isHovered = hoveredId === item.key;
                const isDimmed = hoveredId !== null && !isHovered;

                const completedWidthPct = (item.completed / maxScale) * 100;
                const pendingWidthPct = (item.pending / maxScale) * 100;
                const fallbackReceivedPct =
                  item.completed === 0 && item.pending === 0 && item.received > 0
                    ? (item.received / maxScale) * 100
                    : 0;

                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`report-hbar-row ${isHovered ? 'is-hovered' : ''} ${isDimmed ? 'is-dimmed' : ''}`}
                    onMouseEnter={() => setHoveredId(item.key)}
                    onFocus={() => setHoveredId(item.key)}
                    onBlur={() => setHoveredId(null)}
                    onClick={() => setHoveredId((prev) => (prev === item.key ? null : item.key))}
                  >
                    <div className="report-hbar-top">
                      <span className="report-hbar-name" title={item.name}>
                        {item.name}
                      </span>
                      <div className="report-hbar-stats">
                        <span className="report-hbar-counts">
                          <span className="report-hbar-count--green">{item.completed} atend.</span>
                          <span className="report-hbar-sep">·</span>
                          <span className="report-hbar-count--amber">{item.pending} pend.</span>
                          <span className="report-hbar-sep">·</span>
                          <span className="report-hbar-count--received">{item.received} rec.</span>
                        </span>
                        <span className="report-hbar-share">{item.sharePct}%</span>
                      </div>
                    </div>

                    <div className="report-hbar-track" aria-hidden="true">
                      {completedWidthPct > 0 && (
                        <span
                          className="report-hbar-segment report-hbar-segment--completed"
                          style={{ width: `${Math.min(100, completedWidthPct)}%` }}
                        />
                      )}
                      {pendingWidthPct > 0 && (
                        <span
                          className="report-hbar-segment report-hbar-segment--pending"
                          style={{
                            width: `${Math.min(100 - Math.min(100, completedWidthPct), pendingWidthPct)}%`,
                          }}
                        />
                      )}
                      {fallbackReceivedPct > 0 && (
                        <span
                          className="report-hbar-segment report-hbar-segment--received"
                          style={{ width: `${Math.min(100, fallbackReceivedPct)}%` }}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export default function ReportCharts({ summary }) {
  if (!summary) return null;

  return (
    <section className="report-charts-section" aria-label="Gráficas ejecutivas del período">
      <div className="report-charts-top-grid">
        <AttentionFlowChart
          timeline={summary.timeline || []}
          period={summary.meta?.period}
        />
        <StatusDistributionChart
          kpis={summary.kpis}
          pendingByStatus={summary.pendingByStatus}
        />
      </div>

      <EntityParticipationChart
        bySystem={summary.bySystem || []}
        byArea={summary.byArea || []}
      />
    </section>
  );
}
