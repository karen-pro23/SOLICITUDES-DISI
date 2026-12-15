import { useState, useEffect, useMemo, useCallback } from 'react';
import { X, Plus, Camera, FileText, Layers, Power } from 'lucide-react';
import {
  getSystems as fetchSystems,
  createSystem,
  updateSystem,
  deleteSystem,
  getModules as fetchModules,
  getRequestTypes as fetchTypes,
} from '../services/api';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import './AdminPage.css';

// ── Helpers ──────────────────────────────────────
function useSearch(items) {
  const [q, setQ] = useState('');
  const filtered = useMemo(() => {
    if (!q.trim()) return items;
    const term = q.toUpperCase();
    return items.filter((item) =>
      Object.values(item).some((v) => v !== null && v !== undefined && String(v).toUpperCase().includes(term))
    );
  }, [items, q]);
  return { q, setQ, filtered };
}

function Toggle({ checked, onChange, disabled }) {
  return (
    <button
      type="button"
      className={`mgmt-toggle ${checked ? 'mgmt-toggle--on' : ''} ${disabled ? 'mgmt-toggle--disabled' : ''}`}
      onClick={onChange}
      disabled={disabled}
      aria-pressed={checked}
    >
      <span className="mgmt-toggle-knob" />
    </button>
  );
}

function StatusDot({ active }) {
  return <span className={`mgmt-dot ${active ? 'mgmt-dot--green' : 'mgmt-dot--red'}`} />;
}

function Badge({ children, variant }) {
  return <span className={`mgmt-badge mgmt-badge--${variant || 'default'}`}>{children}</span>;
}

// ── Main Component ───────────────────────────────
export default function ModuleManagement() {
  const { user } = useAuth();
  const canMutateTypes = ['super_admin', 'admin', 'director'].includes(user?.role);

  const [systems, setSystems] = useState([]);
  const [modules, setModules] = useState([]);
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedSystemId, setSelectedSystemId] = useState(null);

  // Forms
  const [systemForm, setSystemForm] = useState({ name: '', description: '', isActive: true });
  const [moduleForm, setModuleForm] = useState({
    name: '',
    description: '',
    systemId: '',
    isSystems: true,
    isActive: true,
  });
  const [typeForm, setTypeForm] = useState({
    name: '',
    code: '',
    requiresScreenshot: true,
    requiresDocument: true,
  });

  const [editingSystem, setEditingSystem] = useState(null);
  const [editingModule, setEditingModule] = useState(null);
  const [editingType, setEditingType] = useState(null);

  // Collapsible sections
  const [showSystemForm, setShowSystemForm] = useState(false);
  const [showModuleForm, setShowModuleForm] = useState(false);
  const [showTypeForm, setShowTypeForm] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [s, m, t] = await Promise.all([fetchSystems(), fetchModules(), fetchTypes()]);
      setSystems(Array.isArray(s) ? s : []);
      setModules(Array.isArray(m) ? m : []);
      setTypes(Array.isArray(t) ? t : []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al cargar sistemas y módulos');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const selectedSystem = useMemo(
    () => systems.find((s) => String(s.system_id) === String(selectedSystemId)) || null,
    [systems, selectedSystemId]
  );

  const visibleModules = useMemo(() => {
    if (!selectedSystemId) return modules;
    return modules.filter((m) => String(m.system_id) === String(selectedSystemId));
  }, [modules, selectedSystemId]);

  const sysSearch = useSearch(systems);
  const modSearch = useSearch(visibleModules);
  const typeSearch = useSearch(types);

  // ── System CRUD ────────────────────────────────
  async function handleSystemSubmit(e) {
    e.preventDefault();
    try {
      if (editingSystem) {
        const updated = await updateSystem(editingSystem, {
          name: systemForm.name,
          description: systemForm.description,
          isActive: systemForm.isActive,
        });
        setSystems((prev) =>
          prev.map((s) => (s.system_id === editingSystem ? { ...s, ...updated } : s))
        );
        setModules((prev) =>
          prev.map((m) => (String(m.system_id) === String(editingSystem) ? { ...m, system_name: updated.name } : m))
        );
        setEditingSystem(null);
        toast.success('Sistema actualizado');
      } else {
        const created = await createSystem({
          name: systemForm.name,
          description: systemForm.description,
        });
        setSystems((prev) => [...prev, { ...created, module_count: 0, active_module_count: 0 }]);
        setSelectedSystemId(created.system_id);
        toast.success('Sistema creado');
      }
      setSystemForm({ name: '', description: '', isActive: true });
      setShowSystemForm(false);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al guardar sistema');
    }
  }

  async function handleToggleSystemActive(sys, e) {
    e.stopPropagation();
    try {
      const updated = await updateSystem(sys.system_id, { isActive: !sys.is_active });
      setSystems((prev) =>
        prev.map((s) => (s.system_id === sys.system_id ? { ...s, ...updated } : s))
      );
      toast.success(updated.is_active ? 'Sistema activado' : 'Sistema desactivado');
    } catch (err) {
      toast.error(err.response?.data?.error || 'No se pudo cambiar el estado');
    }
  }

  async function handleDeleteSystem(sys, e) {
    e.stopPropagation();
    if (!confirm(`¿Eliminar el sistema "${sys.name}"? Esta acción no se puede deshacer.`)) return;
    try {
      await deleteSystem(sys.system_id);
      setSystems((prev) => prev.filter((s) => s.system_id !== sys.system_id));
      if (String(selectedSystemId) === String(sys.system_id)) {
        setSelectedSystemId(null);
      }
      toast.success('Sistema eliminado');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al eliminar sistema');
    }
  }

  function startEditSystem(sys, e) {
    e.stopPropagation();
    setEditingSystem(sys.system_id);
    setSystemForm({
      name: sys.name,
      description: sys.description || '',
      isActive: Boolean(sys.is_active),
    });
    setShowSystemForm(true);
  }

  function cancelEditSystem() {
    setEditingSystem(null);
    setSystemForm({ name: '', description: '', isActive: true });
    setShowSystemForm(false);
  }

  // ── Module CRUD ────────────────────────────────
  async function handleModuleSubmit(e) {
    e.preventDefault();
    try {
      if (editingModule) {
        const { data } = await api.put(`/admin/modules/${editingModule}`, {
          name: moduleForm.name,
          description: moduleForm.description,
          systemId: moduleForm.systemId || null,
          isSystems: moduleForm.isSystems,
          isActive: moduleForm.isActive,
        });
        setModules((prev) => prev.map((m) => (m.module_id === editingModule ? data.module : m)));
        setEditingModule(null);
        toast.success('Módulo actualizado');
      } else {
        const { data } = await api.post('/admin/modules', {
          name: moduleForm.name,
          description: moduleForm.description,
          systemId: moduleForm.systemId || null,
          isSystems: moduleForm.isSystems,
        });
        setModules((prev) => [...prev, data.module]);
        toast.success('Módulo creado');
      }
      const updatedSystems = await fetchSystems();
      if (Array.isArray(updatedSystems)) setSystems(updatedSystems);
      setModuleForm({
        name: '',
        description: '',
        systemId: selectedSystemId ? String(selectedSystemId) : '',
        isSystems: true,
        isActive: true,
      });
      setShowModuleForm(false);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al guardar módulo');
    }
  }

  async function handleDeleteModule(id, name) {
    if (!confirm(`¿Eliminar módulo "${name}"? Esta acción no se puede deshacer.`)) return;
    try {
      await api.delete(`/admin/modules/${id}`);
      setModules((prev) => prev.filter((m) => m.module_id !== id));
      const updatedSystems = await fetchSystems();
      if (Array.isArray(updatedSystems)) setSystems(updatedSystems);
      toast.success('Módulo eliminado');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al eliminar módulo');
    }
  }

  function openNewModuleForm() {
    setEditingModule(null);
    setModuleForm({
      name: '',
      description: '',
      systemId: selectedSystemId ? String(selectedSystemId) : '',
      isSystems: true,
      isActive: true,
    });
    setShowModuleForm((v) => !v);
  }

  function startEditModule(m) {
    setEditingModule(m.module_id);
    setModuleForm({
      name: m.name,
      description: m.description || '',
      systemId: m.system_id ? String(m.system_id) : '',
      isSystems: Boolean(m.is_systems),
      isActive: Boolean(m.is_active),
    });
    setShowModuleForm(true);
  }

  function cancelEditModule() {
    setEditingModule(null);
    setModuleForm({
      name: '',
      description: '',
      systemId: selectedSystemId ? String(selectedSystemId) : '',
      isSystems: true,
      isActive: true,
    });
    setShowModuleForm(false);
  }

  // ── Type CRUD ──────────────────────────────────
  async function handleTypeSubmit(e) {
    e.preventDefault();
    try {
      if (editingType) {
        const { data } = await api.put(`/admin/request-types/${editingType}`, typeForm);
        setTypes((prev) => prev.map((t) => (t.request_type_id === editingType ? data.requestType : t)));
        setEditingType(null);
        toast.success('Tipo actualizado');
      } else {
        const { data } = await api.post('/admin/request-types', typeForm);
        setTypes((prev) => [...prev, data.requestType]);
        toast.success('Tipo creado');
      }
      setTypeForm({ name: '', code: '', requiresScreenshot: true, requiresDocument: true });
      setShowTypeForm(false);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error');
    }
  }

  async function handleDeleteType(id, name) {
    if (!confirm(`¿Eliminar tipo "${name}"? Esta acción no se puede deshacer.`)) return;
    try {
      await api.delete(`/admin/request-types/${id}`);
      setTypes((prev) => prev.filter((t) => t.request_type_id !== id));
      toast.success('Tipo eliminado');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al eliminar');
    }
  }

  function startEditType(t) {
    setEditingType(t.request_type_id);
    setTypeForm({
      name: t.name,
      code: t.code,
      requiresScreenshot: t.requires_screenshot,
      requiresDocument: t.requires_document,
    });
    setShowTypeForm(true);
  }

  function cancelEditType() {
    setEditingType(null);
    setTypeForm({ name: '', code: '', requiresScreenshot: true, requiresDocument: true });
    setShowTypeForm(false);
  }

  if (loading) {
    return (
      <div className="admin-page">
        <div className="mgmt-skeleton">
          {[1, 2, 3, 4].map((i) => <div key={i} className="mgmt-skeleton-card" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <div className="page-header">
        <h1>Sistemas y Módulos</h1>
        <p className="page-subtitle">
          Administra los sistemas institucionales (SIGES, SUGES, CIRTA, BIENES...), sus módulos y los tipos de solicitud
        </p>
      </div>

      {/* ═══ SISTEMAS ═══ */}
      <section className="mgmt-section">
        <div className="mgmt-section-header">
          <div className="mgmt-section-title">
            <Layers size={20} />
            <h2>Sistemas</h2>
            <Badge variant="blue">{systems.length}</Badge>
          </div>
          <div className="mgmt-section-actions">
            <div className="mgmt-search">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
              <input
                type="text"
                placeholder="Buscar sistemas..."
                value={sysSearch.q}
                onChange={(e) => sysSearch.setQ(e.target.value)}
              />
            </div>
            <button
              className="btn btn-primary btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              onClick={() => { cancelEditSystem(); setShowSystemForm((v) => !v); }}
            >
              {showSystemForm ? <><X size={15} /> Cancelar</> : <><Plus size={15} /> Nuevo Sistema</>}
            </button>
          </div>
        </div>

        {showSystemForm && (
          <div className="mgmt-form-panel">
            <form onSubmit={handleSystemSubmit} className="mgmt-form">
              <div className={`mgmt-form-grid ${editingSystem ? '' : 'mgmt-form-grid--2col'}`}>
                <div className="form-group">
                  <label>Nombre del sistema</label>
                  <input
                    value={systemForm.name}
                    onChange={(e) => setSystemForm({ ...systemForm, name: e.target.value.toLocaleUpperCase() })}
                    placeholder="Ej: SIGES"
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Descripción</label>
                  <input
                    value={systemForm.description}
                    onChange={(e) => setSystemForm({ ...systemForm, description: e.target.value.toLocaleUpperCase() })}
                    placeholder="Opcional"
                  />
                </div>
                {editingSystem && (
                  <div className="form-group form-group--toggle">
                    <label>Activo</label>
                    <Toggle
                      checked={systemForm.isActive}
                      onChange={() => setSystemForm({ ...systemForm, isActive: !systemForm.isActive })}
                    />
                  </div>
                )}
              </div>
              <div className="mgmt-form-footer">
                {editingSystem && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={cancelEditSystem}>
                    Cancelar
                  </button>
                )}
                <button type="submit" className="btn btn-primary btn-sm">
                  {editingSystem ? 'Actualizar Sistema' : 'Crear Sistema'}
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="mgmt-list">
          {sysSearch.filtered.length === 0 && (
            <div className="mgmt-empty">
              <Layers size={32} opacity={0.4} />
              <p>{sysSearch.q ? 'No se encontraron sistemas' : 'No hay sistemas creados'}</p>
            </div>
          )}
          {sysSearch.filtered.map((s) => {
            const isSelected = String(selectedSystemId) === String(s.system_id);
            const modCount = Number(s.module_count ?? modules.filter((m) => String(m.system_id) === String(s.system_id)).length);
            return (
              <div
                key={s.system_id}
                className={`mgmt-card mgmt-card--selectable ${isSelected ? 'mgmt-card--selected' : ''}`}
                onClick={() => setSelectedSystemId(isSelected ? null : s.system_id)}
                title={isSelected ? 'Clic para mostrar todos los módulos' : `Clic para ver los módulos de ${s.name}`}
              >
                <div className="mgmt-card-body">
                  <div className="mgmt-card-info">
                    <StatusDot active={s.is_active} />
                    <div>
                      <div className="mgmt-card-name">{s.name}</div>
                      {s.description && <div className="mgmt-card-desc">{s.description}</div>}
                    </div>
                  </div>
                  <div className="mgmt-card-tags">
                    <Badge variant="blue">{modCount} {modCount === 1 ? 'módulo' : 'módulos'}</Badge>
                    <Badge variant={s.is_active ? 'green' : 'red'}>
                      {s.is_active ? 'Activo' : 'Inactivo'}
                    </Badge>
                  </div>
                </div>
                <div className="mgmt-card-actions">
                  <button
                    type="button"
                    className="mgmt-icon-btn"
                    onClick={(e) => handleToggleSystemActive(s, e)}
                    title={s.is_active ? 'Desactivar sistema' : 'Activar sistema'}
                  >
                    <Power size={15} />
                  </button>
                  <button
                    type="button"
                    className="mgmt-icon-btn"
                    onClick={(e) => startEditSystem(s, e)}
                    title="Editar"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  </button>
                  <button
                    type="button"
                    className="mgmt-icon-btn mgmt-icon-btn--danger"
                    onClick={(e) => handleDeleteSystem(s, e)}
                    title="Eliminar"
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ═══ MÓDULOS ═══ */}
      <section className="mgmt-section">
        <div className="mgmt-section-header">
          <div className="mgmt-section-title">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
            <h2>Módulos</h2>
            <Badge variant="blue">{modSearch.filtered.length}</Badge>
            {selectedSystem && (
              <button
                type="button"
                className="mgmt-filter-pill"
                onClick={() => setSelectedSystemId(null)}
                title="Quitar filtro de sistema"
              >
                <span>Sistema: {selectedSystem.name}</span>
                <X size={12} />
              </button>
            )}
          </div>
          <div className="mgmt-section-actions">
            <div className="mgmt-search">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
              <input
                type="text"
                placeholder="Buscar módulos..."
                value={modSearch.q}
                onChange={(e) => modSearch.setQ(e.target.value)}
              />
            </div>
            <button
              className="btn btn-primary btn-sm"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              onClick={openNewModuleForm}
            >
              {showModuleForm ? <><X size={15} /> Cancelar</> : <><Plus size={15} /> Nuevo Módulo</>}
            </button>
          </div>
        </div>

        {/* Form colapsable */}
        {showModuleForm && (
          <div className="mgmt-form-panel">
            <form onSubmit={handleModuleSubmit} className="mgmt-form">
              <div className="mgmt-form-grid mgmt-form-grid--4col">
                <div className="form-group">
                  <label>Sistema al que pertenece</label>
                  <select
                    value={moduleForm.systemId}
                    onChange={(e) => setModuleForm({ ...moduleForm, systemId: e.target.value })}
                  >
                    <option value="">Sin sistema asignado</option>
                    {systems.map((s) => (
                      <option key={s.system_id} value={String(s.system_id)}>
                        {s.name}{!s.is_active ? ' (Inactivo)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label>Nombre</label>
                  <input
                    value={moduleForm.name}
                    onChange={(e) => setModuleForm({ ...moduleForm, name: e.target.value.toLocaleUpperCase() })}
                    placeholder="Ej: TESORERÍA"
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Descripción</label>
                  <input
                    value={moduleForm.description}
                    onChange={(e) => setModuleForm({ ...moduleForm, description: e.target.value.toLocaleUpperCase() })}
                    placeholder="Opcional"
                  />
                </div>
                <div className="form-group form-group--toggle">
                  <label>Es de Sistemas</label>
                  <Toggle
                    checked={moduleForm.isSystems}
                    onChange={() => setModuleForm({ ...moduleForm, isSystems: !moduleForm.isSystems })}
                  />
                </div>
              </div>
              {editingModule && (
                <div className="mgmt-form-toggles">
                  <label className="mgmt-toggle-row">
                    <span>Módulo activo</span>
                    <Toggle
                      checked={moduleForm.isActive}
                      onChange={() => setModuleForm({ ...moduleForm, isActive: !moduleForm.isActive })}
                    />
                  </label>
                </div>
              )}
              <div className="mgmt-form-footer">
                {editingModule && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={cancelEditModule}>
                    Cancelar
                  </button>
                )}
                <button type="submit" className="btn btn-primary btn-sm">
                  {editingModule ? 'Actualizar Módulo' : 'Crear Módulo'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Lista de módulos */}
        <div className="mgmt-list">
          {modSearch.filtered.length === 0 && (
            <div className="mgmt-empty">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.4"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
              <p>
                {modSearch.q
                  ? 'No se encontraron módulos'
                  : selectedSystem
                    ? `No hay módulos asignados a ${selectedSystem.name}`
                    : 'No hay módulos creados'}
              </p>
            </div>
          )}
          {modSearch.filtered.map((m) => (
            <div key={m.module_id} className="mgmt-card">
              <div className="mgmt-card-body">
                <div className="mgmt-card-info">
                  <StatusDot active={m.is_active} />
                  <div>
                    <div className="mgmt-card-name">{m.name}</div>
                    {m.description && <div className="mgmt-card-desc">{m.description}</div>}
                  </div>
                </div>
                <div className="mgmt-card-tags">
                  {m.system_name ? (
                    <Badge variant="purple">{m.system_name}</Badge>
                  ) : (
                    <Badge variant="gray">Sin sistema</Badge>
                  )}
                  <Badge variant={m.is_active ? 'green' : 'red'}>
                    {m.is_active ? 'Activo' : 'Inactivo'}
                  </Badge>
                </div>
              </div>
              <div className="mgmt-card-actions">
                <button className="mgmt-icon-btn" onClick={() => startEditModule(m)} title="Editar">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </button>
                <button className="mgmt-icon-btn mgmt-icon-btn--danger" onClick={() => handleDeleteModule(m.module_id, m.name)} title="Eliminar">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ═══ TIPOS DE SOLICITUD ═══ */}
      <section className="mgmt-section">
        <div className="mgmt-section-header">
          <div className="mgmt-section-title">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
            <h2>Tipos de Solicitud</h2>
            <Badge variant="blue">{types.length}</Badge>
          </div>
          <div className="mgmt-section-actions">
            <div className="mgmt-search">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
              <input
                type="text"
                placeholder="Buscar tipos..."
                value={typeSearch.q}
                onChange={(e) => typeSearch.setQ(e.target.value)}
              />
            </div>
            {canMutateTypes && (
              <button
                className="btn btn-primary btn-sm"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                onClick={() => { cancelEditType(); setShowTypeForm((v) => !v); }}
              >
                {showTypeForm ? <><X size={15} /> Cancelar</> : <><Plus size={15} /> Nuevo</>}
              </button>
            )}
          </div>
        </div>

        {/* Form colapsable */}
        {canMutateTypes && showTypeForm && (
          <div className="mgmt-form-panel">
            <form onSubmit={handleTypeSubmit} className="mgmt-form">
              <div className="mgmt-form-grid mgmt-form-grid--2col">
                <div className="form-group">
                  <label>Nombre</label>
                  <input
                    value={typeForm.name}
                    onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value.toLocaleUpperCase() })}
                    placeholder="Ej: CORRECCIÓN DE ERRORES"
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Código</label>
                  <input
                    value={typeForm.code}
                    onChange={(e) => setTypeForm({ ...typeForm, code: e.target.value.toLocaleUpperCase() })}
                    placeholder="Ej: CERR"
                    required
                  />
                </div>
              </div>
              <div className="mgmt-form-toggles">
                <label className="mgmt-toggle-row">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                  <span>Captura de pantalla</span>
                  <Toggle
                    checked={typeForm.requiresScreenshot}
                    onChange={() => setTypeForm({ ...typeForm, requiresScreenshot: !typeForm.requiresScreenshot })}
                  />
                </label>
                <label className="mgmt-toggle-row">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                  <span>Documento soporte</span>
                  <Toggle
                    checked={typeForm.requiresDocument}
                    onChange={() => setTypeForm({ ...typeForm, requiresDocument: !typeForm.requiresDocument })}
                  />
                </label>
              </div>
              <div className="mgmt-form-footer">
                {editingType && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={cancelEditType}>
                    Cancelar
                  </button>
                )}
                <button type="submit" className="btn btn-primary btn-sm">
                  {editingType ? 'Actualizar Tipo' : 'Crear Tipo'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Lista de tipos */}
        <div className="mgmt-list">
          {typeSearch.filtered.length === 0 && (
            <div className="mgmt-empty">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.4"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
              <p>{typeSearch.q ? 'No se encontraron tipos' : 'No hay tipos creados'}</p>
            </div>
          )}
          {typeSearch.filtered.map((t) => (
            <div key={t.request_type_id} className="mgmt-card">
              <div className="mgmt-card-body">
                <div className="mgmt-card-info">
                  <div className="mgmt-card-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                  </div>
                  <div>
                    <div className="mgmt-card-name">{t.name}</div>
                    <div className="mgmt-card-desc">
                      Código: <strong>{t.code}</strong>
                    </div>
                  </div>
                </div>
                <div className="mgmt-card-tags">
                  <Badge variant={t.requires_screenshot ? 'green' : 'gray'}>
                    {t.requires_screenshot ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><Camera size={12} /> Captura</span> : 'Sin captura'}
                  </Badge>
                  <Badge variant={t.requires_document ? 'green' : 'gray'}>
                    {t.requires_document ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}><FileText size={12} /> Documento</span> : 'Sin documento'}
                  </Badge>
                </div>
              </div>
              {canMutateTypes && (
                <div className="mgmt-card-actions">
                  <button className="mgmt-icon-btn" onClick={() => startEditType(t)} title="Editar">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  </button>
                  <button className="mgmt-icon-btn mgmt-icon-btn--danger" onClick={() => handleDeleteType(t.request_type_id, t.name)} title="Eliminar">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
