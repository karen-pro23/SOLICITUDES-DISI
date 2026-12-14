import { useState, useEffect, useCallback, useMemo } from 'react';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  BarChart3,
  Building2,
  ClipboardList,
  Layers,
  LayoutGrid,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { reportApi } from '../services/api';
import ReportToolbar from '../components/reports/ReportToolbar';
import ReportKpiCards from '../components/reports/ReportKpiCards';
import ReportCharts from '../components/reports/ReportCharts';
import ReportBreakdownTable from '../components/reports/ReportBreakdownTable';
import ReportPersonTable from '../components/reports/ReportPersonTable';
import ReportDetailedRequests from '../components/reports/ReportDetailedRequests';
import ReportWhatsappModal from '../components/reports/ReportWhatsappModal';
import ReportDeliveryModal from '../components/reports/ReportDeliveryModal';
import './AdminPage.css';
import '../components/reports/Reports.css';

const EXECUTIVE_ROLES = [
  'super_admin',
  'admin',
  'director',
  'sub_director',
];

const REPORTING_ROLES = [
  'super_admin',
  'admin',
  'director',
  'sub_director',
  'jefe_area',
  'jefe_st',
];

function getLocalTodayYmd() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function MetricsDashboard() {
  const { user } = useAuth();
  const todayDate = useMemo(() => getLocalTodayYmd(), []);

  const currentUserId = Number(user?.userId ?? user?.user_id) || null;
  const currentUserEmail = user?.email || '';
  const canAccessReports = Boolean(user && REPORTING_ROLES.includes(user.role));
  const canManageDelivery = Boolean(user && EXECUTIVE_ROLES.includes(user.role));

  const [period, setPeriod] = useState('day');
  const [date, setDate] = useState(todayDate);
  const [areaId, setAreaId] = useState('');
  const [systemId, setSystemId] = useState('');
  const [activeTab, setActiveTab] = useState('overview');
  const [whatsappModalOpen, setWhatsappModalOpen] = useState(false);
  const [deliveryModalOpen, setDeliveryModalOpen] = useState(false);

  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [downloadingExecutive, setDownloadingExecutive] = useState(false);
  const [downloadingPersonMap, setDownloadingPersonMap] = useState({});

  useEffect(() => {
    if (!canAccessReports) {
      setLoading(false);
      return undefined;
    }

    let isActive = true;
    setLoading(true);
    setError(null);

    reportApi
      .getSummary({ period, date, areaId, systemId })
      .then((data) => {
        if (!isActive) return;
        setSummary(data);
      })
      .catch((err) => {
        if (!isActive) return;
        const message =
          err?.response?.data?.error ||
          err?.message ||
          'No se pudieron cargar los reportes de gestión';
        setError(message);
      })
      .finally(() => {
        if (isActive) setLoading(false);
      });

    return () => {
      isActive = false;
    };
  }, [canAccessReports, period, date, areaId, systemId, reloadToken]);

  const handlePeriodChange = useCallback(
    (nextPeriod) => {
      setPeriod(nextPeriod);
      if (nextPeriod === 'day') {
        setDate(todayDate);
      }
    },
    [todayDate]
  );

  const handleResetToday = useCallback(() => {
    setPeriod('day');
    setDate(todayDate);
  }, [todayDate]);

  const handleClearFilters = useCallback(() => {
    setAreaId('');
    setSystemId('');
  }, []);

  const handleRetry = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  const handleDownloadExecutivePdf = useCallback(async () => {
    if (downloadingExecutive) return;
    setDownloadingExecutive(true);
    try {
      await reportApi.downloadExecutivePdf({ period, date, areaId, systemId });
      toast.success('Reporte PDF ejecutivo descargado');
    } catch (err) {
      toast.error(err?.message || 'Error al descargar el PDF ejecutivo');
    } finally {
      setDownloadingExecutive(false);
    }
  }, [downloadingExecutive, period, date, areaId, systemId]);

  const handleDownloadPersonPdf = useCallback(
    async (person) => {
      if (!person || person.userId === null || person.userId === undefined) return;
      const targetId = person.userId;

      setDownloadingPersonMap((prev) => ({ ...prev, [targetId]: true }));
      try {
        await reportApi.downloadPersonPdf(targetId, { period, date });
        toast.success(`Reporte individual de ${person.fullName} descargado`);
      } catch (err) {
        toast.error(err?.message || 'Error al descargar el reporte individual');
      } finally {
        setDownloadingPersonMap((prev) => {
          const next = { ...prev };
          delete next[targetId];
          return next;
        });
      }
    },
    [period, date]
  );

  if (!canAccessReports) {
    return (
      <div className="admin-page reports-page">
        <div className="report-restricted-card">
          <ShieldAlert size={36} color="var(--color-warning)" />
          <h2>Acceso restringido</h2>
          <p>
            Su perfil de usuario no tiene permisos para consultar el Centro de Control y Reportes.
          </p>
        </div>
      </div>
    );
  }

  const bySystem = summary?.bySystem || [];
  const byArea = summary?.byArea || [];
  const byPerson = summary?.byPerson || [];
  const detailedCompleted = summary?.detailedRequests?.completed || [];
  const detailedActive = summary?.detailedRequests?.active || [];
  const detailedCount = detailedCompleted.length + detailedActive.length;

  const viewTabs = [
    { id: 'overview', label: 'Vista General', icon: <LayoutGrid size={15} />, count: null },
    { id: 'detail', label: 'Detalle', icon: <ClipboardList size={15} />, count: detailedCount },
    { id: 'charts', label: 'Gráficas', icon: <BarChart3 size={15} />, count: null },
    { id: 'system', label: 'Por Sistema', icon: <Layers size={15} />, count: bySystem.length },
    { id: 'area', label: 'Por Área', icon: <Building2 size={15} />, count: byArea.length },
    { id: 'person', label: 'Por Persona', icon: <Users size={15} />, count: byPerson.length },
  ];

  return (
    <div className="admin-page reports-page">
      <header className="reports-header">
        <div className="reports-header-title-wrap">
          <h1>Centro de Control y Reportes</h1>
          <p className="reports-header-subtitle">
            Seguimiento operativo y reportes ejecutivos del Departamento de Sistemas por período, sistema, área y colaborador.
          </p>
        </div>

        {loading && summary && (
          <span className="reports-refresh-indicator" role="status" aria-live="polite">
            <Loader2 size={15} className="spin-icon" />
            <span>Actualizando...</span>
          </span>
        )}
      </header>

      <ReportToolbar
        period={period}
        date={date}
        todayDate={todayDate}
        areaId={areaId}
        systemId={systemId}
        meta={summary?.meta}
        filterOptions={summary?.filterOptions}
        loading={loading}
        downloadingPdf={downloadingExecutive}
        canManageDelivery={canManageDelivery}
        onPeriodChange={handlePeriodChange}
        onDateChange={setDate}
        onResetToday={handleResetToday}
        onAreaChange={setAreaId}
        onSystemChange={setSystemId}
        onClearFilters={handleClearFilters}
        onDownloadExecutivePdf={handleDownloadExecutivePdf}
        onOpenWhatsapp={() => setWhatsappModalOpen(true)}
        onOpenDelivery={() => setDeliveryModalOpen(true)}
      />

      {error && (
        <div className="report-error-banner" role="alert">
          <div className="report-error-content">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
          <button type="button" className="report-retry-btn" onClick={handleRetry}>
            <RefreshCw size={14} />
            <span>Reintentar</span>
          </button>
        </div>
      )}

      {loading && !summary ? (
        <>
          <div className="report-skeleton-grid" aria-busy="true" aria-label="Cargando indicadores">
            <div className="report-skeleton-box" />
            <div className="report-skeleton-box" />
            <div className="report-skeleton-box" />
            <div className="report-skeleton-box" />
          </div>
          <div className="report-skeleton-table" />
        </>
      ) : summary ? (
        <>
          <ReportKpiCards
            kpis={summary.kpis}
            pendingByStatus={summary.pendingByStatus}
            meta={summary.meta}
          />

          <div className="report-tabs-bar">
            <div className="report-view-tabs" role="tablist" aria-label="Vistas de desglose">
              {viewTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  className={`report-view-tab ${activeTab === tab.id ? 'active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {tab.count !== null && (
                    <span className="report-tab-count">{tab.count}</span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {activeTab === 'overview' && (
            <>
              <ReportCharts summary={summary} />

              <div className="report-overview-grid">
                <ReportBreakdownTable
                  title="Solicitudes por Sistema"
                  entityLabel="Sistema"
                  rows={bySystem}
                  idKey="systemId"
                  icon={<Layers size={17} />}
                  fallbackTag="Otras áreas / ST"
                />
                <ReportBreakdownTable
                  title="Solicitudes por Área"
                  entityLabel="Área"
                  rows={byArea}
                  idKey="areaId"
                  icon={<Building2 size={17} />}
                  fallbackTag="Sin área"
                />
              </div>

              <ReportPersonTable
                rows={byPerson}
                currentUserId={currentUserId}
                downloadingUserIds={downloadingPersonMap}
                onDownloadPersonPdf={handleDownloadPersonPdf}
              />

              <ReportDetailedRequests
                detailedRequests={summary.detailedRequests}
                timeZone={summary?.meta?.timeZone}
              />
            </>
          )}

          {activeTab === 'detail' && (
            <ReportDetailedRequests
              detailedRequests={summary.detailedRequests}
              timeZone={summary?.meta?.timeZone}
            />
          )}

          {activeTab === 'charts' && <ReportCharts summary={summary} />}

          {activeTab === 'system' && (
            <ReportBreakdownTable
              title="Solicitudes por Sistema"
              entityLabel="Sistema"
              rows={bySystem}
              idKey="systemId"
              icon={<Layers size={17} />}
              fallbackTag="Otras áreas / ST"
            />
          )}

          {activeTab === 'area' && (
            <ReportBreakdownTable
              title="Solicitudes por Área"
              entityLabel="Área"
              rows={byArea}
              idKey="areaId"
              icon={<Building2 size={17} />}
              fallbackTag="Sin área"
            />
          )}

          {activeTab === 'person' && (
            <ReportPersonTable
              rows={byPerson}
              currentUserId={currentUserId}
              downloadingUserIds={downloadingPersonMap}
              onDownloadPersonPdf={handleDownloadPersonPdf}
            />
          )}
        </>
      ) : null}

      <ReportWhatsappModal
        isOpen={whatsappModalOpen}
        onClose={() => setWhatsappModalOpen(false)}
        period={period}
        date={date}
        areaId={areaId}
        systemId={systemId}
        meta={summary?.meta}
      />

      {canManageDelivery && (
        <ReportDeliveryModal
          isOpen={deliveryModalOpen}
          onClose={() => setDeliveryModalOpen(false)}
          period={period}
          date={date}
          areaId={areaId}
          systemId={systemId}
          meta={summary?.meta}
          currentUserEmail={currentUserEmail}
        />
      )}
    </div>
  );
}
