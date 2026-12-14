import { Inbox } from 'lucide-react';

function calculateProgressPercent(completed, pending) {
  const comp = Number(completed) || 0;
  const pend = Number(pending) || 0;
  const totalActive = comp + pend;
  if (totalActive <= 0) {
    return comp > 0 ? 100 : 0;
  }
  return Math.round((comp / totalActive) * 100);
}

function getProgressToneClass(percent) {
  if (percent >= 75) return 'report-progress-fill--high';
  if (percent >= 40) return 'report-progress-fill--mid';
  return 'report-progress-fill--low';
}

export default function ReportBreakdownTable({
  title,
  entityLabel,
  rows = [],
  idKey,
  icon = null,
  fallbackTag = 'Sin clasificación',
  emptyMessage = 'No se registraron solicitudes en este período',
}) {
  const totals = rows.reduce(
    (acc, row) => ({
      received: acc.received + (Number(row.received) || 0),
      completed: acc.completed + (Number(row.completed) || 0),
      pending: acc.pending + (Number(row.pending) || 0),
      rejected: acc.rejected + (Number(row.rejected) || 0),
    }),
    { received: 0, completed: 0, pending: 0, rejected: 0 }
  );

  const totalPercent = calculateProgressPercent(totals.completed, totals.pending);

  return (
    <section className="report-card" aria-label={title}>
      <div className="report-card-header">
        <div className="report-card-title-group">
          {icon && (
            <span className="report-card-icon" aria-hidden="true">
              {icon}
            </span>
          )}
          <h3 className="report-card-title">{title}</h3>
          <span className="report-card-count">{rows.length}</span>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="report-empty">
          <Inbox size={28} />
          <p>{emptyMessage}</p>
        </div>
      ) : (
        <div className="report-table-wrap">
          <table className="report-table">
            <thead>
              <tr>
                <th>{entityLabel}</th>
                <th className="col-num">Recibidas</th>
                <th className="col-num">Atendidas</th>
                <th className="col-num">Pendientes</th>
                <th className="col-num">Rechazadas</th>
                <th>Avance</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const isFallback = row[idKey] === null || row[idKey] === undefined;
                const rowKey = isFallback ? `fallback-${row.name}` : `${idKey}-${row[idKey]}`;
                const percent = calculateProgressPercent(row.completed, row.pending);

                return (
                  <tr key={rowKey} className={isFallback ? 'report-row--fallback' : undefined}>
                    <td>
                      <div className="report-entity-cell">
                        <span className="report-entity-name">{row.name}</span>
                        {isFallback && (
                          <span className="report-fallback-tag">{fallbackTag}</span>
                        )}
                      </div>
                    </td>
                    <td className="col-num">{row.received}</td>
                    <td className="col-num">
                      <span className={row.completed > 0 ? 'report-num-completed' : 'report-num-muted'}>
                        {row.completed}
                      </span>
                    </td>
                    <td className="col-num">
                      <span className={row.pending > 0 ? 'report-num-pending' : 'report-num-muted'}>
                        {row.pending}
                      </span>
                    </td>
                    <td className="col-num">
                      <span className={(row.rejected || 0) > 0 ? 'report-num-rejected' : 'report-num-muted'}>
                        {row.rejected ?? 0}
                      </span>
                    </td>
                    <td>
                      <div
                        className="report-progress-cell"
                        title={`Atendidas: ${row.completed} de ${row.completed + row.pending} solicitudes activas`}
                      >
                        <div className="report-progress-track">
                          <div
                            className={`report-progress-fill ${getProgressToneClass(percent)}`}
                            style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
                          />
                        </div>
                        <span className="report-progress-pct">{percent}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td className="col-num">{totals.received}</td>
                <td className="col-num">{totals.completed}</td>
                <td className="col-num">{totals.pending}</td>
                <td className="col-num">{totals.rejected}</td>
                <td>
                  <div className="report-progress-cell">
                    <div className="report-progress-track">
                      <div
                        className={`report-progress-fill ${getProgressToneClass(totalPercent)}`}
                        style={{ width: `${Math.min(100, Math.max(0, totalPercent))}%` }}
                      />
                    </div>
                    <span className="report-progress-pct">{totalPercent}%</span>
                  </div>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
