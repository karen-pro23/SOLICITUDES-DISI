import { useMemo, useState } from 'react';
import {
  FileDown,
  Loader2,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

const ROLE_LABELS = {
  super_admin: 'Super Administrador',
  admin: 'Administrador',
  director: 'Director',
  sub_director: 'Subdirector',
  jefe_area: 'Jefe de Área',
  jefe_st: 'Jefe de Servicio Técnico',
  developer: 'Desarrollador',
  tecnico: 'Técnico',
  recepcion: 'Recepción',
};

function formatCollaboratorSubtitle(person) {
  if (person.userId === null || person.userId === undefined) {
    return 'Solicitudes sin colaborador asignado';
  }
  const roleLabel = person.role ? (ROLE_LABELS[person.role] || person.role) : '';
  if (person.position && roleLabel) {
    return `${person.position} · ${roleLabel}`;
  }
  return person.position || roleLabel || '';
}

export default function ReportPersonTable({
  rows = [],
  currentUserId = null,
  downloadingUserIds = {},
  onDownloadPersonPdf,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);

  const hasCurrentUserInList = useMemo(
    () => currentUserId !== null && rows.some((row) => row.userId === currentUserId),
    [rows, currentUserId]
  );

  const filteredRows = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();

    return rows.filter((row) => {
      if (onlyMine && currentUserId !== null && row.userId !== currentUserId) {
        return false;
      }

      if (!normalizedQuery) return true;

      const haystack = [
        row.fullName,
        row.username,
        row.areaName,
        row.position,
        row.role ? ROLE_LABELS[row.role] || row.role : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return haystack.includes(normalizedQuery);
    });
  }, [rows, searchQuery, onlyMine, currentUserId]);

  const clearLocalFilters = () => {
    setSearchQuery('');
    setOnlyMine(false);
  };

  return (
    <section className="report-card" aria-label="Rendimiento por persona">
      <div className="report-card-header">
        <div className="report-card-title-group">
          <span className="report-card-icon" aria-hidden="true">
            <Users size={17} />
          </span>
          <h3 className="report-card-title">Rendimiento por Persona</h3>
          <span className="report-card-count">{filteredRows.length}</span>
        </div>

        <div className="report-person-controls">
          <div className="report-search-box">
            <span className="report-search-icon" aria-hidden="true">
              <Search size={15} />
            </span>
            <input
              type="text"
              className="report-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar colaborador o área..."
              aria-label="Buscar colaborador o área"
            />
            {searchQuery && (
              <button
                type="button"
                className="report-search-clear"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {hasCurrentUserInList && (
            <button
              type="button"
              className={`report-self-toggle ${onlyMine ? 'active' : ''}`}
              onClick={() => setOnlyMine((prev) => !prev)}
              aria-pressed={onlyMine}
              title="Filtrar para ver e imprimir únicamente su gestión"
            >
              <UserCheck size={15} />
              <span>Mi gestión</span>
            </button>
          )}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="report-empty">
          <Users size={28} />
          <p>No se registraron colaboradores con actividad en este período</p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="report-empty">
          <Search size={26} />
          <p>No se encontraron colaboradores que coincidan con el filtro aplicado</p>
          <button
            type="button"
            className="report-today-reset"
            onClick={clearLocalFilters}
          >
            Mostrar todos
          </button>
        </div>
      ) : (
        <div className="report-table-wrap">
          <table className="report-table report-table--person">
            <thead>
              <tr>
                <th>Colaborador</th>
                <th>Área</th>
                <th className="col-num">Recibidas</th>
                <th className="col-num">Atendidas</th>
                <th className="col-num">Pendientes</th>
                <th className="col-num">Rechazadas</th>
                <th className="col-action">Acción</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((person) => {
                const isUnassigned = person.userId === null || person.userId === undefined;
                const isSelf = !isUnassigned && currentUserId !== null && person.userId === currentUserId;
                const isRowLoading = !isUnassigned && Boolean(downloadingUserIds[person.userId]);
                const subtitle = formatCollaboratorSubtitle(person);

                const rowClasses = [
                  isSelf ? 'report-row--self' : '',
                  isUnassigned ? 'report-row--fallback' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <tr
                    key={isUnassigned ? 'unassigned' : `user-${person.userId}`}
                    className={rowClasses || undefined}
                  >
                    <td>
                      <div className="report-person-info">
                        <div className="report-person-name-row">
                          <span className="report-person-name">{person.fullName}</span>
                          {isSelf && <span className="report-self-badge">Tú</span>}
                          {isUnassigned && (
                            <span className="report-fallback-tag">Sin asignar</span>
                          )}
                        </div>
                        {subtitle && (
                          <span className="report-person-meta">{subtitle}</span>
                        )}
                      </div>
                    </td>
                    <td>{person.areaName || '—'}</td>
                    <td className="col-num">{person.received}</td>
                    <td className="col-num">
                      <span className={person.completed > 0 ? 'report-num-completed' : 'report-num-muted'}>
                        {person.completed}
                      </span>
                    </td>
                    <td className="col-num">
                      <span className={person.pending > 0 ? 'report-num-pending' : 'report-num-muted'}>
                        {person.pending}
                      </span>
                    </td>
                    <td className="col-num">
                      <span className={(person.rejected || 0) > 0 ? 'report-num-rejected' : 'report-num-muted'}>
                        {person.rejected ?? 0}
                      </span>
                    </td>
                    <td className="col-action">
                      {isUnassigned ? (
                        <span className="report-num-muted">—</span>
                      ) : (
                        <button
                          type="button"
                          className="report-row-pdf-btn"
                          onClick={() => onDownloadPersonPdf(person)}
                          disabled={isRowLoading}
                          title={`Descargar reporte PDF individual de ${person.fullName}`}
                        >
                          {isRowLoading ? (
                            <>
                              <Loader2 size={14} className="spin-icon" />
                              <span>PDF...</span>
                            </>
                          ) : (
                            <>
                              <FileDown size={14} />
                              <span>PDF</span>
                            </>
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
