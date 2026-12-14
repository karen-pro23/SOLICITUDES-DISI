import axios from 'axios';

// Detectar si está corriendo en Capacitor (app móvil)
const isCapacitor = window.location.protocol === 'capacitor:' 
  || (window.location.hostname === 'localhost' && !window.location.port)
  || window.location.href.startsWith('capacitor://');
const API_BASE = isCapacitor ? 'http://192.168.16.204:3001/api' : '/api';

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

// Enviar token de localStorage como Bearer header (para Capacitor)
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshPromise = null;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Ignorar redirección automática a /login si es una petición pública
    if (originalRequest.url?.startsWith('/public/')) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      const storedRefresh = localStorage.getItem('refreshToken');
      if (!storedRefresh) {
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('accessToken');
        window.location.href = '/login';
        return Promise.reject(error);
      }

      try {
        if (!refreshPromise) {
          refreshPromise = api.post('/auth/refresh', { refreshToken: storedRefresh });
        }

        const { data } = await refreshPromise;
        refreshPromise = null;
        localStorage.setItem('refreshToken', data.refreshToken);
        // Guardar access token para Capacitor
        if (data.accessToken) {
          localStorage.setItem('accessToken', data.accessToken);
        }

        return api(originalRequest);
      } catch (refreshError) {
        refreshPromise = null;
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('accessToken');
        window.location.href = '/login';
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

// Public API
export async function getPublicModules() {
  const { data } = await api.get('/public/modules');
  return data.modules;
}

export async function getPublicRequestTypes() {
  const { data } = await api.get('/public/types');
  return data.requestTypes;
}

export async function getPublicDepartments() {
  const { data } = await api.get('/public/departments');
  return data.departments;
}

export async function getPublicCargos() {
  const { data } = await api.get('/public/cargos');
  return data.cargos;
}

export async function getPersona(cedula) {
  const { data } = await api.get(`/public/persona/${encodeURIComponent(cedula)}`);
  return data.persona;
}

export async function createPersona(personaData) {
  const { data } = await api.post('/public/persona', personaData);
  return data.persona;
}

export async function createPublicRequest(formData) {
  const { data } = await api.post('/public/requests', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function searchPublicRequests(query) {
  const { data } = await api.get('/public/search', { params: { q: query } });
  return data.requests;
}

export async function getPublicRequest(id) {
  const { data } = await api.get(`/public/requests/${id}`);
  return data;
}

// Attachment helpers — build URLs that go through the auth proxy
const ATTACHMENT_BASE = isCapacitor ? 'http://192.168.16.204:3001' : '';

export function getAttachmentDownloadUrl(requestId, fileId) {
  return `${ATTACHMENT_BASE}/api/requests/${requestId}/attachments/${fileId}/download`;
}

export function getAttachmentPreviewUrl(requestId, fileId) {
  return `${ATTACHMENT_BASE}/api/requests/${requestId}/attachments/${fileId}/preview`;
}

// Authenticated API
export async function login(username, password) {
  const { data } = await api.post('/auth/login', { username, password });
  if (data.refreshToken) {
    localStorage.setItem('refreshToken', data.refreshToken);
  }
  // Guardar access token para Capacitor (cookie httpOnly no funciona en apps)
  if (data.accessToken) {
    localStorage.setItem('accessToken', data.accessToken);
  }
  return data;
}

export async function logout() {
  const refreshToken = localStorage.getItem('refreshToken');
  try {
    await api.post('/auth/logout', { refreshToken });
  } finally {
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('accessToken');
  }
}

export async function getMe() {
  const { data } = await api.get('/auth/me');
  return data.user;
}

export async function getRequests(params = {}) {
  const { data } = await api.get('/requests', { params });
  return data;
}

export async function getRequest(id) {
  const { data } = await api.get(`/requests/${id}`);
  return data;
}

export async function getIntakeOptions() {
  const { data } = await api.get('/requests/intake-options');
  return data;
}

export async function createRequest(formData) {
  const { data } = await api.post('/requests', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function createInternalRequest(formData) {
  if (formData instanceof FormData && !formData.has('mode')) {
    formData.append('mode', 'internal');
  }
  const { data } = await api.post('/requests', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function updateRequestStatus(id, status, rejectionReason, assetConsecutive, observation) {
  const payload = { status, rejectionReason };
  if (assetConsecutive) payload.assetConsecutive = assetConsecutive;
  if (observation) payload.observation = observation;
  const { data } = await api.patch(`/requests/${id}/status`, payload);
  return data;
}

export async function deleteRequest(id) {
  const { data } = await api.delete(`/requests/${id}`);
  return data;
}

export async function updateRequestPriority(id, priority) {
  const { data } = await api.patch(`/requests/${id}/priority`, { priority });
  return data;
}

export async function assignRequest(id, data) {
  const res = await api.patch(`/requests/${id}/assign`, data);
  return res.data;
}

export async function addComment(requestId, content, isInternal = false, files = []) {
  const formData = new FormData();
  formData.append('content', content);
  formData.append('isInternal', isInternal);
  
  // Agregar archivos si existen
  for (const file of files) {
    formData.append('files', file);
  }
  
  const { data } = await api.post(`/requests/${requestId}/comments`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
}

export async function getSystems() {
  const { data } = await api.get('/admin/systems');
  return data.systems;
}

export async function createSystem(systemData) {
  const { data } = await api.post('/admin/systems', systemData);
  return data.system;
}

export async function updateSystem(id, systemData) {
  const { data } = await api.put(`/admin/systems/${id}`, systemData);
  return data.system;
}

export async function deleteSystem(id) {
  const { data } = await api.delete(`/admin/systems/${id}`);
  return data;
}

export async function getModules() {
  const { data } = await api.get('/admin/modules');
  return data.modules;
}

export async function getRequestTypes() {
  const { data } = await api.get('/admin/request-types');
  return data.requestTypes;
}

export async function getDepartments() {
  const { data } = await api.get('/admin/departments');
  return data.departments;
}

export async function getUsers() {
  const { data } = await api.get('/admin/users');
  return data.users;
}

export async function getUsersByDepartment(deptId) {
  const { data } = await api.get(`/admin/users/department/${deptId}`);
  return data.users;
}

export async function getUsersByArea(areaId) {
  const { data } = await api.get(`/admin/users/area/${areaId}`);
  return data.users;
}

export async function searchRequesters(query) {
  const { data } = await api.get('/admin/users/search-requesters', { params: { q: query } });
  return data.requesters;
}

export async function createUser(userData) {
  const { data } = await api.post('/admin/users', userData);
  return data.user;
}

export async function updateUser(id, userData) {
  const { data } = await api.put(`/admin/users/${id}`, userData);
  return data.user;
}

export async function deleteUser(id) {
  await api.delete(`/admin/users/${id}`);
}

export async function getMetrics() {
  const { data } = await api.get('/admin/metrics');
  return data.metrics;
}

// AI endpoints
export async function classifyRequest(requestId) {
  const { data } = await api.post('/ai/classify', { requestId });
  return data.clasificacion;
}

export async function generateResponse(requestId, tipoRespuesta, observaciones) {
  const { data } = await api.post('/ai/generate-response', {
    requestId,
    tipoRespuesta,
    observaciones,
  });
  return data.respuesta;
}

// Area endpoints
export async function getAreasByDepartment(departmentId) {
  const { data } = await api.get(`/areas/department/${departmentId}`);
  return data.areas;
}

export async function createArea(departmentId, name, description) {
  const { data } = await api.post('/areas', { departmentId, name, description });
  return data.area;
}

export async function updateArea(areaId, name, description, isActive) {
  const { data } = await api.patch(`/areas/${areaId}`, { name, description, isActive });
  return data.area;
}

export async function deleteArea(areaId) {
  await api.delete(`/areas/${areaId}`);
}

export async function getMyAreas() {
  const { data } = await api.get('/areas/my-areas');
  return data.areas;
}

// Service Ticket endpoints
export async function createServiceTicket(data) {
  const { data: result } = await api.post('/service-tickets', data);
  return result.ticket;
}

export async function getServiceTickets(params = {}) {
  const { data } = await api.get('/service-tickets', { params });
  return data;
}

export async function getServiceTicket(code) {
  const { data } = await api.get(`/service-tickets/${code}`);
  return data.ticket;
}

export async function acceptServiceTicket(id, assetConsecutive) {
  const { data } = await api.patch(`/service-tickets/${id}/accept`, { assetConsecutive });
  return data.ticket;
}

export async function rejectServiceTicket(id, reason, assetConsecutive) {
  const { data } = await api.patch(`/service-tickets/${id}/reject`, { reason, assetConsecutive });
  return data.ticket;
}

export async function assignServiceTicket(id, technicianId, assetConsecutive) {
  const { data } = await api.patch(`/service-tickets/${id}/assign`, { technicianId, assetConsecutive });
  return data.ticket;
}

export async function closeServiceTicket(id, data) {
  const { data: result } = await api.patch(`/service-tickets/${id}/close`, data, {
    headers: data instanceof FormData ? { 'Content-Type': 'multipart/form-data' } : {},
  });
  return result.ticket;
}

export async function getPublicServiceTicket(code) {
  const { data } = await api.get(`/service-tickets/public/${code}`);
  return data.ticket;
}

export async function rateServiceTicket(code, satisfaction) {
  const { data } = await api.patch(`/service-tickets/public/${code}/rate`, { satisfaction });
  return data.ticket;
}

export async function getServiceTicketStats() {
  const { data } = await api.get('/service-tickets/stats');
  return data.stats;
}

export async function getServiceTypes() {
  const { data } = await api.get('/service-tickets/service-types');
  return data.serviceTypes;
}

export async function getServiceTicketSummaryPdf(ticketId = null) {
  const url = ticketId ? `/service-tickets/${ticketId}/pdf` : '/service-tickets/summary-pdf';
  const response = await api.get(url, { responseType: 'blob' });
  return new Blob([response.data], { type: 'application/pdf' });
}

export async function getServiceTicketTechnicians() {
  const { data } = await api.get('/service-tickets/technicians');
  return data.technicians;
}

// Executive Control & Reporting API
function buildCleanReportParams(params = {}) {
  const clean = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      clean[key] = value;
    }
  }
  return clean;
}

function extractFilenameFromDisposition(contentDisposition, fallbackFilename) {
  if (!contentDisposition || typeof contentDisposition !== 'string') {
    return fallbackFilename;
  }

  const utf8Match = contentDisposition.match(/filename\*\s*=\s*UTF-8''([^;\n]+)/i);
  if (utf8Match && utf8Match[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      return utf8Match[1].trim().replace(/^["']|["']$/g, '') || fallbackFilename;
    }
  }

  const quotedMatch = contentDisposition.match(/filename\s*=\s*"([^"]+)"/i);
  if (quotedMatch && quotedMatch[1]) {
    return quotedMatch[1].trim() || fallbackFilename;
  }

  const bareMatch = contentDisposition.match(/filename\s*=\s*([^;\n]+)/i);
  if (bareMatch && bareMatch[1]) {
    return bareMatch[1].trim().replace(/^["']|["']$/g, '') || fallbackFilename;
  }

  return fallbackFilename;
}

async function extractBlobApiError(error, fallbackMessage) {
  const responseData = error?.response?.data;

  if (responseData instanceof Blob) {
    try {
      const text = await responseData.text();
      if (text) {
        const parsed = JSON.parse(text);
        if (parsed?.error) return new Error(parsed.error);
        if (parsed?.message) return new Error(parsed.message);
      }
    } catch {
      // Non-JSON blob error payload; fall through to default error message
    }
  } else if (responseData && typeof responseData === 'object') {
    if (responseData.error) return new Error(responseData.error);
    if (responseData.message) return new Error(responseData.message);
  }

  return new Error(error?.message || fallbackMessage);
}

function triggerPdfDownload(blobData, filename) {
  const pdfBlob = blobData instanceof Blob
    ? new Blob([blobData], { type: 'application/pdf' })
    : new Blob([blobData], { type: 'application/pdf' });

  const objectUrl = window.URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  window.setTimeout(() => {
    window.URL.revokeObjectURL(objectUrl);
  }, 1500);
}

async function downloadReportPdf(endpoint, params, fallbackFilename, fallbackErrorMessage) {
  try {
    const response = await api.get(endpoint, {
      params: buildCleanReportParams(params),
      responseType: 'blob',
    });

    const contentDisposition = response.headers?.['content-disposition'];
    const filename = extractFilenameFromDisposition(contentDisposition, fallbackFilename);
    triggerPdfDownload(response.data, filename);
    return { filename };
  } catch (error) {
    throw await extractBlobApiError(error, fallbackErrorMessage);
  }
}

export const reportApi = {
  async getSummary(params = {}) {
    const { data } = await api.get('/reports/summary', {
      params: buildCleanReportParams(params),
    });
    return data;
  },

  async getPersonReport(userId, params = {}) {
    const { data } = await api.get(`/reports/person/${userId}`, {
      params: buildCleanReportParams(params),
    });
    return data;
  },

  async downloadExecutivePdf(params = {}) {
    const periodSlug = params.period || 'day';
    const dateSlug = params.date || 'actual';
    const fallbackFilename = `reporte-ejecutivo-${periodSlug}-${dateSlug}.pdf`;
    return downloadReportPdf(
      '/reports/executive-pdf',
      params,
      fallbackFilename,
      'No se pudo generar el PDF ejecutivo'
    );
  },

  async downloadPersonPdf(userId, params = {}) {
    const periodSlug = params.period || 'day';
    const dateSlug = params.date || 'actual';
    const fallbackFilename = `reporte-persona-${userId}-${periodSlug}-${dateSlug}.pdf`;
    return downloadReportPdf(
      `/reports/person/${userId}/pdf`,
      params,
      fallbackFilename,
      'No se pudo generar el PDF individual del colaborador'
    );
  },

  async getWhatsappSummary(params = {}) {
    const { data } = await api.get('/reports/whatsapp-summary', {
      params: buildCleanReportParams(params),
    });
    return data;
  },

  async getDeliverySettings() {
    const { data } = await api.get('/reports/delivery-settings');
    return data;
  },

  async updateDeliverySettings(payload = {}) {
    const { data } = await api.put('/reports/delivery-settings', payload);
    return data;
  },

  async sendReportEmail(payload = {}) {
    const { data } = await api.post('/reports/send-email', buildCleanReportParams(payload));
    return data;
  },

  async getEmailPreview(previewId) {
    const { data } = await api.get(`/reports/email-preview/${encodeURIComponent(previewId)}`);
    return data;
  },

  async downloadEmailPreviewPdf(previewId, fallbackFilename = 'reporte-ejecutivo.pdf') {
    return downloadReportPdf(
      '/reports/email-preview/' + encodeURIComponent(previewId) + '/pdf',
      {},
      fallbackFilename,
      'No se pudo descargar el PDF adjunto de la prueba'
    );
  },
};

export default api;
