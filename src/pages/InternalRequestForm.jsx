import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  FilePlus2,
  UserCheck,
  Clock,
  UploadCloud,
  X,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  AlertCircle,
  Send,
  RefreshCw,
  ArrowLeft,
  Info,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getIntakeOptions, createInternalRequest } from '../services/api';
import './InternalRequestForm.css';

const MAX_IMAGES = 5;
const MAX_DOCS = 5;
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB (matches backend limit)

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

const ALLOWED_DOC_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
]);

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const DOC_EXTENSIONS = new Set(['.pdf', '.xlsx', '.xls', '.csv']);

const PRIORITY_OPTIONS = [
  { value: 'baja', label: 'Baja' },
  { value: 'media', label: 'Media' },
  { value: 'alta', label: 'Alta' },
];

function getExtension(filename = '') {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

function classifyFile(file) {
  if (!file) return null;
  const ext = getExtension(file.name);
  if (ALLOWED_IMAGE_TYPES.has(file.type) || IMAGE_EXTENSIONS.has(ext)) {
    return 'image';
  }
  if (ALLOWED_DOC_TYPES.has(file.type) || DOC_EXTENSIONS.has(ext)) {
    return 'document';
  }
  return null;
}

function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function InternalRequestForm() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [loadingOptions, setLoadingOptions] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [areas, setAreas] = useState([]);
  const [modules, setModules] = useState([]);
  const [systems, setSystems] = useState([]);
  const [users, setUsers] = useState([]);

  // Form fields
  const [areaId, setAreaId] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [moduleId, setModuleId] = useState('');
  const [systemId, setSystemId] = useState('');
  const [priority, setPriority] = useState('media');
  const [requesterNote, setRequesterNote] = useState('');
  const [processDescription, setProcessDescription] = useState('');

  // Attachments (unified zone, split cleanly into screenshots & documents)
  const [screenshots, setScreenshots] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [isDragOver, setIsDragOver] = useState(false);

  // Submission & validation
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef(null);
  const previewUrlsRef = useRef(new Map());

  const loadOptions = useCallback(async () => {
    setLoadingOptions(true);
    setOptionsError('');
    try {
      const data = await getIntakeOptions();
      setAreas(Array.isArray(data?.areas) ? data.areas : []);
      setModules(Array.isArray(data?.modules) ? data.modules : []);
      setSystems(Array.isArray(data?.systems) ? data.systems : []);
      setUsers(Array.isArray(data?.users) ? data.users : []);
    } catch (err) {
      setOptionsError(
        err.response?.data?.error || 'No se pudieron cargar las áreas, sistemas y responsables.'
      );
    } finally {
      setLoadingOptions(false);
    }
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  // Clean up object URLs on unmount
  useEffect(() => {
    const urlMap = previewUrlsRef.current;
    return () => {
      urlMap.forEach((url) => URL.revokeObjectURL(url));
      urlMap.clear();
    };
  }, []);

  // Modules offered depend on the chosen system (nested in intake-options.systems)
  const availableModules = useMemo(() => {
    if (!systemId) return [];
    const system = systems.find((s) => String(s.system_id) === String(systemId));
    return Array.isArray(system?.modules) ? system.modules : [];
  }, [systems, systemId]);

  const handleSystemChange = (e) => {
    setSystemId(e.target.value);
    setModuleId('');
  };

  const selectedArea = useMemo(
    () => areas.find((a) => String(a.area_id) === String(areaId)) || null,
    [areas, areaId]
  );

  // Group users: members of the selected area first, then all other active collaborators
  const { areaUsers, otherUsers } = useMemo(() => {
    if (!areaId) {
      return { areaUsers: [], otherUsers: users };
    }
    const inArea = [];
    const others = [];
    for (const u of users) {
      if (String(u.area_id) === String(areaId)) {
        inArea.push(u);
      } else {
        others.push(u);
      }
    }
    return { areaUsers: inArea, otherUsers: others };
  }, [users, areaId]);

  const appendFiles = useCallback((fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const newImages = [];
    const newDocs = [];
    const rejectedMessages = [];

    let imgCount = screenshots.length;
    let docCount = documents.length;

    for (const file of incoming) {
      const kind = classifyFile(file);
      if (!kind) {
        rejectedMessages.push(`Formato no permitido: ${file.name}`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        rejectedMessages.push(`${file.name} supera el límite de 50 MB`);
        continue;
      }

      if (kind === 'image') {
        if (imgCount >= MAX_IMAGES) {
          rejectedMessages.push(`Máximo ${MAX_IMAGES} imágenes permitidas`);
          continue;
        }
        imgCount += 1;
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const previewUrl = URL.createObjectURL(file);
        previewUrlsRef.current.set(id, previewUrl);
        newImages.push({ id, file, previewUrl, kind: 'image' });
      } else {
        if (docCount >= MAX_DOCS) {
          rejectedMessages.push(`Máximo ${MAX_DOCS} documentos permitidos`);
          continue;
        }
        docCount += 1;
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        newDocs.push({ id, file, kind: 'document' });
      }
    }

    if (newImages.length > 0) {
      setScreenshots((prev) => [...prev, ...newImages]);
    }
    if (newDocs.length > 0) {
      setDocuments((prev) => [...prev, ...newDocs]);
    }
    if (rejectedMessages.length > 0) {
      toast.error(rejectedMessages[0]);
    }
  }, [screenshots.length, documents.length]);

  // Support pasting screenshots directly from clipboard (e.g., WhatsApp captures)
  useEffect(() => {
    function handlePaste(e) {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles = [];
      for (const item of items) {
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) pastedFiles.push(file);
        }
      }
      if (pastedFiles.length > 0) {
        appendFiles(pastedFiles);
        toast.success(
          pastedFiles.length === 1
            ? 'Captura adjuntada desde el portapapeles'
            : `${pastedFiles.length} archivos adjuntados desde el portapapeles`
        );
      }
    }

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [appendFiles]);

  function handleRemoveAttachment(kind, id) {
    if (kind === 'image') {
      const url = previewUrlsRef.current.get(id);
      if (url) {
        URL.revokeObjectURL(url);
        previewUrlsRef.current.delete(id);
      }
      setScreenshots((prev) => prev.filter((item) => item.id !== id));
    } else {
      setDocuments((prev) => prev.filter((item) => item.id !== id));
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (e.dataTransfer?.files?.length) {
      appendFiles(e.dataTransfer.files);
    }
  }

  function handleFileChange(e) {
    if (e.target.files?.length) {
      appendFiles(e.target.files);
    }
    e.target.value = '';
  }

  function formatUserOptionLabel(u, includeArea = false) {
    const isSelf = user && String(u.user_id) === String(user.userId);
    const selfTag = isSelf ? ' (Tú)' : '';
    const areaTag = includeArea && u.area_name ? ` · ${u.area_name}` : '';
    return `${u.full_name}${selfTag}${areaTag}`;
  }

  function validateForm() {
    const errors = {};
    if (!areaId) {
      errors.areaId = 'Selecciona el área destino.';
    }
    if (!processDescription.trim()) {
      errors.processDescription = 'Describe los detalles de la solicitud.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitError('');

    if (!validateForm()) {
      toast.error('Completa los campos obligatorios antes de registrar.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      formData.append('mode', 'internal');
      formData.append('areaId', areaId);
      formData.append('priority', priority);
      formData.append('processDescription', processDescription.trim());

      if (assignedTo) {
        formData.append('assignedTo', assignedTo);
      }
      if (systemId) {
        formData.append('systemId', systemId);
      }
      if (moduleId) {
        formData.append('moduleId', moduleId);
      }
      if (requesterNote.trim()) {
        formData.append('requesterNote', requesterNote.trim());
      }

      for (const item of screenshots) {
        formData.append('screenshots', item.file);
      }
      for (const item of documents) {
        formData.append('documents', item.file);
      }

      const res = await createInternalRequest(formData);
      const created = res?.request;
      const ticketCode = created?.ticket_code || 'registrada';

      toast.success(`Solicitud ${ticketCode} registrada`);

      if (created?.request_id) {
        navigate(`/requests/${created.request_id}`);
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      const message =
        err.response?.data?.error || 'No se pudo registrar la solicitud interna.';
      setSubmitError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  const allAttachments = useMemo(
    () => [...screenshots, ...documents],
    [screenshots, documents]
  );

  const creatorDisplayName = user?.fullName || user?.full_name || user?.username || 'Usuario';
  const canManageAreas = ['super_admin', 'admin', 'director'].includes(user?.role);

  return (
    <div className="internal-intake-page">
      <div className="internal-intake-topbar">
        <button
          type="button"
          className="internal-back-link"
          onClick={() => navigate('/dashboard')}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Volver a Solicitudes</span>
        </button>

        <div className="internal-creator-badge" title="Usuario que registra la solicitud">
          <span className="internal-creator-dot" aria-hidden="true" />
          <span>Cargada por:</span>
          <strong>{creatorDisplayName}</strong>
        </div>
      </div>

      <section className="internal-intake-card" aria-labelledby="internal-intake-title">
        <header className="internal-intake-header">
          <div className="internal-intake-icon" aria-hidden="true">
            <FilePlus2 size={22} />
          </div>
          <div>
            <h1 id="internal-intake-title" className="internal-intake-title">
              Nueva Solicitud Interna
            </h1>
            <p className="internal-intake-subtitle">
              Registra requerimientos recibidos por canales internos y dirígelos directamente al área o responsable.
            </p>
          </div>
        </header>

        {optionsError && (
          <div className="internal-alert internal-alert--error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span className="internal-alert-text">{optionsError}</span>
            <button
              type="button"
              className="internal-retry-btn"
              onClick={loadOptions}
            >
              <RefreshCw size={14} aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}

        {submitError && (
          <div className="internal-alert internal-alert--error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span className="internal-alert-text">{submitError}</span>
          </div>
        )}

        {loadingOptions ? (
          <div className="internal-skeleton" aria-busy="true" aria-label="Cargando opciones">
            <div className="internal-skeleton-row" />
            <div className="internal-skeleton-row" />
            <div className="internal-skeleton-area" />
          </div>
        ) : (
          <form className="internal-intake-form" onSubmit={handleSubmit} noValidate>
            {/* Row 1: Área destino + Responsable */}
            <div className="internal-form-grid">
              <div className="internal-field">
                <label htmlFor="intake-area" className="internal-label">
                  Área destino <span className="internal-required">*</span>
                </label>
                <select
                  id="intake-area"
                  value={areaId}
                  onChange={(e) => {
                    setAreaId(e.target.value);
                    if (fieldErrors.areaId) {
                      setFieldErrors((prev) => ({ ...prev, areaId: '' }));
                    }
                  }}
                  className={fieldErrors.areaId ? 'is-invalid' : ''}
                  disabled={areas.length === 0 || submitting}
                  aria-required="true"
                  aria-invalid={Boolean(fieldErrors.areaId)}
                >
                  <option value="">
                    {areas.length === 0 ? 'Sin áreas configuradas' : 'Seleccionar área destino...'}
                  </option>
                  {areas.map((area) => (
                    <option key={area.area_id} value={area.area_id}>
                      {area.name}
                    </option>
                  ))}
                </select>

                {fieldErrors.areaId && (
                  <span className="internal-field-error" role="alert">
                    {fieldErrors.areaId}
                  </span>
                )}

                {areas.length === 0 && !optionsError && (
                  <div className="internal-empty-areas-hint">
                    <Info size={15} aria-hidden="true" />
                    <span>
                      No hay áreas activas creadas todavía.{' '}
                      {canManageAreas ? (
                        <Link to="/admin/areas">Crear áreas en Gestión de Áreas →</Link>
                      ) : (
                        <>Solicita a un administrador crearlas en <Link to="/admin/areas">Áreas</Link>.</>
                      )}
                    </span>
                  </div>
                )}
              </div>

              <div className="internal-field">
                <label htmlFor="intake-assignee" className="internal-label">
                  Responsable <span className="internal-optional">(opcional)</span>
                </label>
                <select
                  id="intake-assignee"
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  disabled={submitting}
                >
                  <option value="">Sin asignar (dejar en bandeja del área)</option>
                  {selectedArea && areaUsers.length > 0 ? (
                    <>
                      <optgroup label={`Equipo de ${selectedArea.name}`}>
                        {areaUsers.map((u) => (
                          <option key={u.user_id} value={u.user_id}>
                            {formatUserOptionLabel(u, false)}
                          </option>
                        ))}
                      </optgroup>
                      {otherUsers.length > 0 && (
                        <optgroup label="Otros colaboradores">
                          {otherUsers.map((u) => (
                            <option key={u.user_id} value={u.user_id}>
                              {formatUserOptionLabel(u, true)}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </>
                  ) : (
                    users.map((u) => (
                      <option key={u.user_id} value={u.user_id}>
                        {formatUserOptionLabel(u, true)}
                      </option>
                    ))
                  )}
                </select>

                <div
                  className={`internal-status-hint ${
                    assignedTo ? 'internal-status-hint--assigned' : 'internal-status-hint--pending'
                  }`}
                  aria-live="polite"
                >
                  {assignedTo ? (
                    <>
                      <UserCheck size={14} aria-hidden="true" />
                      <span>Se creará en estado <strong>ASIGNADA</strong></span>
                    </>
                  ) : (
                    <>
                      <Clock size={14} aria-hidden="true" />
                      <span>Quedará <strong>PENDIENTE</strong> en la bandeja del área</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Row 2: Sistema + Módulo */}
            <div className="internal-form-grid">
              <div className="internal-field">
                <label htmlFor="intake-system" className="internal-label">
                  Sistema <span className="internal-optional">(opcional)</span>
                </label>
                <select
                  id="intake-system"
                  value={systemId}
                  onChange={handleSystemChange}
                  disabled={submitting}
                >
                  <option value="">No aplica / Sin sistema</option>
                  {systems.map((s) => (
                    <option key={s.system_id} value={s.system_id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="internal-field">
                <label htmlFor="intake-module" className="internal-label">
                  Módulo <span className="internal-optional">(opcional)</span>
                </label>
                <select
                  id="intake-module"
                  value={moduleId}
                  onChange={(e) => setModuleId(e.target.value)}
                  disabled={submitting || !systemId}
                >
                  <option value="">
                    {systemId ? 'Sin módulo específico' : 'Seleccione primero un sistema'}
                  </option>
                  {availableModules.map((m) => (
                    <option key={m.module_id} value={m.module_id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Row 3: Prioridad */}
            <div className="internal-form-grid">
              <div className="internal-field">
                <span className="internal-label" id="intake-priority-label">
                  Prioridad
                </span>
                <div
                  className="internal-priority-segment"
                  role="radiogroup"
                  aria-labelledby="intake-priority-label"
                >
                  {PRIORITY_OPTIONS.map((opt) => {
                    const isSelected = priority === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={submitting}
                        className={`internal-priority-btn internal-priority-btn--${opt.value} ${
                          isSelected ? 'is-active' : ''
                        }`}
                        onClick={() => setPriority(opt.value)}
                      >
                        <span className="internal-priority-dot" aria-hidden="true" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Row 3: Observación / Quién la pidió */}
            <div className="internal-field">
              <label htmlFor="intake-requester-note" className="internal-label">
                Observación / Quién la pidió <span className="internal-optional">(opcional)</span>
              </label>
              <input
                id="intake-requester-note"
                type="text"
                value={requesterNote}
                onChange={(e) => setRequesterNote(e.target.value)}
                placeholder="Ej. WhatsApp — Dirección de Tesorería / María Pérez"
                maxLength={250}
                disabled={submitting}
              />
            </div>

            {/* Row 4: Detalles de la solicitud */}
            <div className="internal-field">
              <div className="internal-label-row">
                <label htmlFor="intake-description" className="internal-label">
                  Detalles de la solicitud <span className="internal-required">*</span>
                </label>
                <span className="internal-char-counter">
                  {processDescription.trim().length} caracteres
                </span>
              </div>
              <textarea
                id="intake-description"
                rows={4}
                value={processDescription}
                onChange={(e) => {
                  setProcessDescription(e.target.value);
                  if (fieldErrors.processDescription) {
                    setFieldErrors((prev) => ({ ...prev, processDescription: '' }));
                  }
                }}
                placeholder="Describe el requerimiento o incidente recibido..."
                className={fieldErrors.processDescription ? 'is-invalid' : ''}
                disabled={submitting}
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.processDescription)}
              />
              {fieldErrors.processDescription && (
                <span className="internal-field-error" role="alert">
                  {fieldErrors.processDescription}
                </span>
              )}
            </div>

            {/* Row 5: Unified Attachments */}
            <div className="internal-field">
              <div className="internal-label-row">
                <label htmlFor="intake-attachments" className="internal-label">
                  Adjuntos <span className="internal-optional">(opcional)</span>
                </label>
                <span className="internal-upload-counters">
                  Imágenes: {screenshots.length}/{MAX_IMAGES} · Documentos: {documents.length}/{MAX_DOCS}
                </span>
              </div>

              <div
                className={`internal-dropzone ${isDragOver ? 'is-dragover' : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setIsDragOver(false);
                }}
                onDrop={handleDrop}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                role="button"
                tabIndex={0}
                aria-label="Adjuntar imágenes o documentos"
              >
                <input
                  ref={fileInputRef}
                  id="intake-attachments"
                  type="file"
                  multiple
                  accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.xlsx,.xls,.csv"
                  className="internal-file-input-hidden"
                  onChange={handleFileChange}
                  disabled={submitting}
                />
                <div className="internal-dropzone-icon" aria-hidden="true">
                  <UploadCloud size={22} />
                </div>
                <p className="internal-dropzone-title">
                  Arrastra archivos aquí, <span className="internal-dropzone-link">examina</span> o pega capturas con <kbd>Ctrl</kbd>+<kbd>V</kbd>
                </p>
                <p className="internal-dropzone-meta">
                  Imágenes (JPG, PNG, WEBP, GIF — máx. {MAX_IMAGES}) y documentos (PDF, XLSX, XLS, CSV — máx. {MAX_DOCS})
                </p>
              </div>

              {allAttachments.length > 0 && (
                <ul className="internal-file-chips" aria-label="Archivos adjuntos seleccionados">
                  {allAttachments.map((item) => {
                    const ext = getExtension(item.file.name);
                    const isSpreadsheet = ext === '.xlsx' || ext === '.xls' || ext === '.csv';
                    return (
                      <li key={item.id} className="internal-file-chip">
                        {item.kind === 'image' && item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="internal-file-thumb"
                          />
                        ) : (
                          <span className="internal-file-chip-icon" aria-hidden="true">
                            {isSpreadsheet ? (
                              <FileSpreadsheet size={16} />
                            ) : item.kind === 'image' ? (
                              <ImageIcon size={16} />
                            ) : (
                              <FileText size={16} />
                            )}
                          </span>
                        )}
                        <div className="internal-file-chip-meta">
                          <span className="internal-file-chip-name" title={item.file.name}>
                            {item.file.name}
                          </span>
                          <span className="internal-file-chip-size">
                            {item.kind === 'image' ? 'Imagen' : 'Documento'} · {formatFileSize(item.file.size)}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="internal-file-chip-remove"
                          onClick={() => handleRemoveAttachment(item.kind, item.id)}
                          aria-label={`Quitar ${item.file.name}`}
                          disabled={submitting}
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Footer actions */}
            <div className="internal-form-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => navigate('/dashboard')}
                disabled={submitting}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="btn btn-primary internal-submit-btn"
                disabled={submitting || areas.length === 0}
              >
                {submitting ? (
                  <>
                    <span className="internal-btn-spinner" aria-hidden="true" />
                    <span>Registrando...</span>
                  </>
                ) : (
                  <>
                    <Send size={16} aria-hidden="true" />
                    <span>Registrar Solicitud</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
