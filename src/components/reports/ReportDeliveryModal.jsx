import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileDown,
  Info,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Save,
  Send,
  X,
} from 'lucide-react';
import { reportApi } from '../../services/api';

const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Lunes' },
  { value: 2, label: 'Martes' },
  { value: 3, label: 'Miércoles' },
  { value: 4, label: 'Jueves' },
  { value: 5, label: 'Viernes' },
  { value: 6, label: 'Sábado' },
  { value: 7, label: 'Domingo' },
];

function formatActiveScope(meta) {
  const filters = meta?.appliedFilters || {};
  const parts = [];

  if (filters.requestTypeName) {
    parts.push(`Ámbito: ${filters.requestTypeName}`);
  }
  if (filters.areaName) {
    parts.push(`Área: ${filters.areaName}`);
  } else if (filters.areaId) {
    parts.push(`Área #${filters.areaId}`);
  }
  if (filters.systemName) {
    parts.push(`Sistema: ${filters.systemName}`);
  } else if (filters.systemId) {
    parts.push(`Sistema #${filters.systemId}`);
  }

  return parts.length > 0
    ? parts.join(' · ')
    : 'Oficina completa (todas las áreas y sistemas)';
}

function formatDateTimeLabel(isoValue, timeZone = 'America/Caracas') {
  if (!isoValue) return 'Sin envíos registrados aún';
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) return String(isoValue);

  try {
    return new Intl.DateTimeFormat('es-VE', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(parsed);
  } catch {
    return parsed.toLocaleString('es-ES');
  }
}

export default function ReportDeliveryModal({
  isOpen,
  onClose,
  period,
  date,
  areaId,
  systemId,
  meta,
  currentUserEmail,
}) {
  const [activeTab, setActiveTab] = useState('test');
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [settings, setSettings] = useState(null);

  // Tab 1: Test send state
  const [testRecipients, setTestRecipients] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [previewData, setPreviewData] = useState(null);
  const [downloadingPreviewPdf, setDownloadingPreviewPdf] = useState(false);

  // Tab 2: Schedule form state
  const [recipients, setRecipients] = useState('');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [dailyEnabled, setDailyEnabled] = useState(false);
  const [dailyTime, setDailyTime] = useState('17:00');
  const [weeklyEnabled, setWeeklyEnabled] = useState(false);
  const [weeklyDay, setWeeklyDay] = useState(5);
  const [weeklyTime, setWeeklyTime] = useState('17:00');
  const [savingSchedule, setSavingSchedule] = useState(false);

  const scopeSummary = useMemo(() => formatActiveScope(meta), [meta]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const hydrateFromSettings = useCallback(
    (data) => {
      setSettings(data);
      const savedRecipients = (data?.recipients || '').trim();
      setRecipients(savedRecipients);
      setWhatsappPhone(data?.whatsappPhone || '');
      setDailyEnabled(Boolean(data?.dailyEnabled));
      setDailyTime(data?.dailyTime || '17:00');
      setWeeklyEnabled(Boolean(data?.weeklyEnabled));
      setWeeklyDay(Number(data?.weeklyDay) || 5);
      setWeeklyTime(data?.weeklyTime || '17:00');

      const fallbackRecipient = (currentUserEmail || '').trim() || 'direccion@sistemas.gob';
      setTestRecipients(savedRecipients || fallbackRecipient);
    },
    [currentUserEmail]
  );

  useEffect(() => {
    if (!isOpen) {
      setTestResult(null);
      setPreviewData(null);
      setActiveTab('test');
      return undefined;
    }

    let isActive = true;
    setLoadingSettings(true);
    setSettingsError(null);

    reportApi
      .getDeliverySettings()
      .then((data) => {
        if (!isActive) return;
        hydrateFromSettings(data);
      })
      .catch((err) => {
        if (!isActive) return;
        const message =
          err?.response?.data?.error ||
          err?.message ||
          'No se pudo cargar la configuración de entrega de reportes';
        setSettingsError(message);
      })
      .finally(() => {
        if (isActive) setLoadingSettings(false);
      });

    return () => {
      isActive = false;
    };
  }, [isOpen, reloadToken, hydrateFromSettings]);

  const handleBackdropClick = (event) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const handleSendTest = async (event) => {
    event.preventDefault();
    if (sendingTest) return;

    const cleanRecipients = testRecipients.trim();
    if (!cleanRecipients) {
      toast.error('Indique al menos un correo destinatario para la prueba');
      return;
    }

    setSendingTest(true);
    try {
      const res = await reportApi.sendReportEmail({
        period,
        date,
        areaId,
        systemId,
        recipients: cleanRecipients,
      });

      setTestResult(res);

      if (res?.previewId) {
        const preview = await reportApi.getEmailPreview(res.previewId);
        setPreviewData(preview);
      } else {
        setPreviewData(null);
      }

      if (res?.mode === 'smtp') {
        toast.success('Correo ejecutivo enviado correctamente');
      } else {
        toast.success('Vista previa del correo ejecutivo generada');
      }
    } catch (err) {
      const message =
        err?.response?.data?.error ||
        err?.message ||
        'No se pudo procesar el envío de prueba';
      toast.error(message);
    } finally {
      setSendingTest(false);
    }
  };

  const handleDownloadPreviewPdf = async () => {
    const targetPreviewId = previewData?.previewId || testResult?.previewId;
    const targetFilename = previewData?.filename || testResult?.filename || 'reporte-ejecutivo.pdf';
    if (!targetPreviewId || downloadingPreviewPdf) return;

    setDownloadingPreviewPdf(true);
    try {
      await reportApi.downloadEmailPreviewPdf(targetPreviewId, targetFilename);
      toast.success('PDF adjunto descargado');
    } catch (err) {
      toast.error(err?.message || 'No se pudo descargar el PDF adjunto de la prueba');
    } finally {
      setDownloadingPreviewPdf(false);
    }
  };

  const handleSaveSchedule = async (event) => {
    event.preventDefault();
    if (savingSchedule) return;

    if ((dailyEnabled || weeklyEnabled) && !recipients.trim()) {
      toast.error('Debe registrar al menos un correo destinatario para activar el envío automático');
      return;
    }

    setSavingSchedule(true);
    try {
      const updated = await reportApi.updateDeliverySettings({
        recipients: recipients.trim(),
        whatsappPhone: whatsappPhone.trim(),
        dailyEnabled,
        dailyTime: dailyTime || '17:00',
        weeklyEnabled,
        weeklyDay: Number(weeklyDay) || 5,
        weeklyTime: weeklyTime || '17:00',
      });

      setSettings(updated);
      setRecipients(updated?.recipients || '');
      setWhatsappPhone(updated?.whatsappPhone || '');
      if (updated?.recipients) {
        setTestRecipients(updated.recipients);
      }
      toast.success('Programación automática guardada correctamente');
    } catch (err) {
      const message =
        err?.response?.data?.error ||
        err?.message ||
        'No se pudo guardar la programación automática';
      toast.error(message);
    } finally {
      setSavingSchedule(false);
    }
  };

  if (!isOpen) return null;

  const smtpConfigured = Boolean(settings?.smtpConfigured);
  const smtpIdentity = settings?.smtpUser || settings?.smtpFrom || 'SMTP activo';
  const activeFilename = previewData?.filename || testResult?.filename || 'reporte-ejecutivo.pdf';
  const activeTimeZone = settings?.timeZone || meta?.timeZone || 'America/Caracas';

  return (
    <div
      className="report-modal-backdrop"
      onClick={handleBackdropClick}
      role="presentation"
    >
      <div
        className="report-modal report-modal--lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-delivery-modal-title"
      >
        <header className="report-modal-header">
          <div className="report-modal-title-wrap">
            <span className="report-modal-icon report-modal-icon--delivery" aria-hidden="true">
              <Mail size={19} />
            </span>
            <div>
              <h2 id="report-delivery-modal-title" className="report-modal-title">
                Entrega Ejecutiva por Correo y Automatización
              </h2>
              <p className="report-modal-subtitle">
                Envío directo a Dirección con resumen detallado de solicitudes y PDF oficial adjunto
              </p>
            </div>
          </div>

          <button
            type="button"
            className="report-modal-close"
            onClick={onClose}
            aria-label="Cerrar ventana de correo y programación"
          >
            <X size={18} />
          </button>
        </header>

        <div className="report-modal-tabs" role="tablist" aria-label="Opciones de entrega por correo">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'test'}
            className={`report-modal-tab ${activeTab === 'test' ? 'active' : ''}`}
            onClick={() => setActiveTab('test')}
          >
            <Send size={15} />
            <span>Probar Envío Ahora</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'schedule'}
            className={`report-modal-tab ${activeTab === 'schedule' ? 'active' : ''}`}
            onClick={() => setActiveTab('schedule')}
          >
            <CalendarClock size={15} />
            <span>Programación Automática</span>
          </button>
        </div>

        <div className="report-modal-body">
          {loadingSettings ? (
            <div className="report-modal-loading" role="status" aria-live="polite">
              <Loader2 size={26} className="spin-icon" />
              <span>Cargando configuración de entrega...</span>
            </div>
          ) : settingsError ? (
            <div className="report-error-banner" role="alert">
              <div className="report-error-content">
                <AlertCircle size={18} />
                <span>{settingsError}</span>
              </div>
              <button
                type="button"
                className="report-retry-btn"
                onClick={() => setReloadToken((prev) => prev + 1)}
              >
                <RefreshCw size={14} />
                <span>Reintentar</span>
              </button>
            </div>
          ) : activeTab === 'test' ? (
            <div className="report-delivery-panel">
              <div className="report-delivery-context">
                <div className="report-delivery-context-item">
                  <span className="report-delivery-context-label">Período activo</span>
                  <strong className="report-delivery-context-value">
                    {meta?.periodTypeLabel || 'DIARIO'} — {meta?.periodLabel || date}
                  </strong>
                </div>
                <div className="report-delivery-context-item">
                  <span className="report-delivery-context-label">Alcance / Filtros</span>
                  <strong className="report-delivery-context-value">{scopeSummary}</strong>
                </div>
              </div>

              {smtpConfigured ? (
                <div className="report-smtp-banner report-smtp-banner--ready" role="status">
                  <CheckCircle2 size={18} />
                  <div>
                    <strong>Correo SMTP configurado ({smtpIdentity})</strong>
                    <p>
                      Los envíos de prueba y programados se entregan directamente en la bandeja de entrada de los destinatarios indicados.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="report-smtp-banner report-smtp-banner--preview" role="status">
                  <Info size={18} />
                  <div>
                    <strong>Modo Vista Previa Activo</strong>
                    <p>
                      Puede enviar una prueba ahora mismo para previsualizar el correo exacto con el detalle de cada solicitud y su PDF adjunto. Para enviar a correos reales (ej. Gmail), configure <code>SMTP_USER</code> y <code>SMTP_PASS</code> en <code>backend/.env</code>.
                    </p>
                  </div>
                </div>
              )}

              <form className="report-test-form" onSubmit={handleSendTest}>
                <div className="report-form-field">
                  <label htmlFor="report-test-recipients" className="report-form-label">
                    Correo(s) destino para la prueba
                  </label>
                  <div className="report-test-input-row">
                    <div className="report-input-wrap report-input-wrap--full">
                      <span className="report-input-icon" aria-hidden="true">
                        <Mail size={15} />
                      </span>
                      <input
                        id="report-test-recipients"
                        type="text"
                        className="report-text-input report-text-input--with-icon"
                        value={testRecipients}
                        onChange={(e) => setTestRecipients(e.target.value)}
                        placeholder="direccion@sistemas.gob, subdireccion@sistemas.gob"
                      />
                    </div>

                    <button
                      type="submit"
                      className="report-pdf-cta"
                      disabled={sendingTest || !testRecipients.trim()}
                    >
                      {sendingTest ? (
                        <>
                          <Loader2 size={16} className="spin-icon" />
                          <span>Generando envío...</span>
                        </>
                      ) : (
                        <>
                          <Send size={16} />
                          <span>Enviar prueba ahora</span>
                        </>
                      )}
                    </button>
                  </div>
                  <span className="report-form-hint">
                    Puede separar múltiples direcciones con coma (,).
                  </span>
                </div>
              </form>

              {testResult && (
                <section className="report-preview-card" aria-label="Resultado del envío de prueba">
                  <div className="report-preview-header">
                    <div className="report-preview-status">
                      {testResult.mode === 'smtp' ? (
                        <>
                          <CheckCircle2 size={18} className="report-preview-status-icon is-smtp" />
                          <div>
                            <strong>
                              Correo enviado correctamente a: {(testResult.recipients || []).join(', ')}
                            </strong>
                            <span className="report-preview-subject">
                              Asunto: {previewData?.subject || testResult.subject}
                            </span>
                          </div>
                        </>
                      ) : (
                        <>
                          <Eye size={18} className="report-preview-status-icon is-preview" />
                          <div>
                            <strong>
                              Prueba generada en Modo Vista Previa — así exactamente lo recibirá Dirección:
                            </strong>
                            <span className="report-preview-subject">
                              Asunto: {previewData?.subject || testResult.subject} · Destinatarios: {(testResult.recipients || []).join(', ')}
                            </span>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="report-preview-actions">
                      {(previewData?.previewId || testResult.previewId) && (
                        <button
                          type="button"
                          className="report-btn-secondary report-btn-secondary--sm"
                          onClick={handleDownloadPreviewPdf}
                          disabled={downloadingPreviewPdf}
                        >
                          {downloadingPreviewPdf ? (
                            <>
                              <Loader2 size={14} className="spin-icon" />
                              <span>Descargando PDF...</span>
                            </>
                          ) : (
                            <>
                              <FileDown size={14} />
                              <span>Descargar PDF adjunto ({activeFilename})</span>
                            </>
                          )}
                        </button>
                      )}

                      {testResult.externalPreviewUrl && (
                        <a
                          href={testResult.externalPreviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="report-btn-secondary report-btn-secondary--sm report-ext-link"
                        >
                          <span>Abrir buzón de prueba (Ethereal)</span>
                          <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                  </div>

                  {previewData?.html && (
                    <div className="report-preview-frame-wrap">
                      <iframe
                        title="Vista previa del correo"
                        className="report-preview-iframe"
                        sandbox=""
                        srcDoc={previewData.html}
                      />
                    </div>
                  )}
                </section>
              )}
            </div>
          ) : (
            <form className="report-schedule-form" onSubmit={handleSaveSchedule}>
              <div className="report-form-grid">
                <div className="report-form-field">
                  <label htmlFor="report-schedule-recipients" className="report-form-label">
                    Correos destinatarios
                  </label>
                  <div className="report-input-wrap report-input-wrap--full">
                    <span className="report-input-icon" aria-hidden="true">
                      <Mail size={15} />
                    </span>
                    <input
                      id="report-schedule-recipients"
                      type="text"
                      className="report-text-input report-text-input--with-icon"
                      value={recipients}
                      onChange={(e) => setRecipients(e.target.value)}
                      placeholder="directora@correo.com, subdirectora@correo.com"
                    />
                  </div>
                  <span className="report-form-hint">
                    Direcciones de Dirección y Subdirección separadas por coma.
                  </span>
                </div>

                <div className="report-form-field">
                  <label htmlFor="report-schedule-whatsapp" className="report-form-label">
                    Teléfono WhatsApp de Dirección (opcional)
                  </label>
                  <div className="report-input-wrap report-input-wrap--full">
                    <span className="report-input-icon" aria-hidden="true">
                      <Phone size={15} />
                    </span>
                    <input
                      id="report-schedule-whatsapp"
                      type="tel"
                      className="report-text-input report-text-input--with-icon"
                      value={whatsappPhone}
                      onChange={(e) => setWhatsappPhone(e.target.value)}
                      placeholder="Ej: 584121234567"
                    />
                  </div>
                  <span className="report-form-hint">
                    Se pre-cargará automáticamente al abrir el botón de WhatsApp.
                  </span>
                </div>
              </div>

              <div className="report-schedule-cards">
                <div className={`report-schedule-card ${dailyEnabled ? 'is-enabled' : ''}`}>
                  <div className="report-schedule-card-top">
                    <div className="report-schedule-card-info">
                      <h3 className="report-schedule-card-title">Reporte Diario Automático</h3>
                      <p className="report-schedule-card-desc">
                        Envía automáticamente al final del día las solicitudes atendidas, las pendientes y el PDF Ejecutivo.
                      </p>
                    </div>

                    <label className="report-switch" aria-label="Activar reporte diario automático">
                      <input
                        type="checkbox"
                        checked={dailyEnabled}
                        onChange={(e) => setDailyEnabled(e.target.checked)}
                      />
                      <span className="report-switch-slider" />
                    </label>
                  </div>

                  <div className="report-schedule-controls">
                    <div className="report-schedule-control-item">
                      <label htmlFor="report-daily-time" className="report-schedule-sublabel">
                        <Clock size={13} />
                        <span>Hora de envío ({activeTimeZone})</span>
                      </label>
                      <input
                        id="report-daily-time"
                        type="time"
                        className="report-time-input"
                        value={dailyTime}
                        onChange={(e) => setDailyTime(e.target.value || '17:00')}
                        disabled={!dailyEnabled}
                      />
                    </div>
                  </div>
                </div>

                <div className={`report-schedule-card ${weeklyEnabled ? 'is-enabled' : ''}`}>
                  <div className="report-schedule-card-top">
                    <div className="report-schedule-card-info">
                      <h3 className="report-schedule-card-title">Reporte Semanal Automático</h3>
                      <p className="report-schedule-card-desc">
                        Envía el consolidado semanal completo con métricas acumuladas, gráficas de gestión y PDF oficial.
                      </p>
                    </div>

                    <label className="report-switch" aria-label="Activar reporte semanal automático">
                      <input
                        type="checkbox"
                        checked={weeklyEnabled}
                        onChange={(e) => setWeeklyEnabled(e.target.checked)}
                      />
                      <span className="report-switch-slider" />
                    </label>
                  </div>

                  <div className="report-schedule-controls">
                    <div className="report-schedule-control-item">
                      <label htmlFor="report-weekly-day" className="report-schedule-sublabel">
                        <span>Día de la semana</span>
                      </label>
                      <select
                        id="report-weekly-day"
                        className="report-select report-select--compact"
                        value={weeklyDay}
                        onChange={(e) => setWeeklyDay(Number(e.target.value))}
                        disabled={!weeklyEnabled}
                      >
                        {WEEKDAY_OPTIONS.map((day) => (
                          <option key={day.value} value={day.value}>
                            {day.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="report-schedule-control-item">
                      <label htmlFor="report-weekly-time" className="report-schedule-sublabel">
                        <Clock size={13} />
                        <span>Hora de envío ({activeTimeZone})</span>
                      </label>
                      <input
                        id="report-weekly-time"
                        type="time"
                        className="report-time-input"
                        value={weeklyTime}
                        onChange={(e) => setWeeklyTime(e.target.value || '17:00')}
                        disabled={!weeklyEnabled}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="report-schedule-audit">
                <div className="report-schedule-audit-row">
                  <span className="report-schedule-audit-label">Último envío registrado:</span>
                  <strong>{formatDateTimeLabel(settings?.lastSentAt, activeTimeZone)}</strong>
                </div>

                {settings?.lastError && (
                  <div className="report-schedule-error" role="alert">
                    <AlertTriangle size={16} />
                    <span>Último error registrado: {settings.lastError}</span>
                  </div>
                )}
              </div>

              <div className="report-schedule-submit-row">
                <button
                  type="button"
                  className="report-btn-ghost"
                  onClick={onClose}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="report-pdf-cta"
                  disabled={savingSchedule}
                >
                  {savingSchedule ? (
                    <>
                      <Loader2 size={16} className="spin-icon" />
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <>
                      <Save size={16} />
                      <span>Guardar programación</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
