import { useState, useEffect, useRef } from 'react';
import {
  Check,
  AlertTriangle,
  User,
  ClipboardList,
  FileText,
  Image,
  FileSpreadsheet,
  Zap,
  Loader2,
  Send,
  X,
  CheckCircle2,
  XCircle,
  Info,
  Lightbulb,
} from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  getModules,
  getRequestTypes,
  getDepartments,
  getRequest,
  getPublicModules,
  getPublicRequestTypes,
  getPublicDepartments,
  createPublicRequest,
  getPersona,
  searchRequesters,
} from '../services/api';
import { useAuth } from '../context/AuthContext';
import PublicHeader from '../components/PublicHeader';
import ImagePreviewModal from '../components/ImagePreviewModal';
import PdfPreviewModal from '../components/PdfPreviewModal';
import LetterSendingAnimation from '../components/LetterSendingAnimation';
import {
  EQUIPMENT_OPTIONS,
  EQUIPMENT_OTHER_VALUE,
  formatEquipmentValue,
} from '../constants/equipmentOptions';
import './RequestForm.css';

// ── Upload Limits & Allowed Types ──────────────────────────────
const MAX_SCREENSHOTS = 5;
const MAX_DOCUMENTS = 5;
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const ALLOWED_DOC_EXTENSIONS = ['.pdf', '.csv', '.xlsx', '.xls'];
const ALLOWED_DOC_MIMES = [
  'application/pdf',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
];

function formatBytes(bytes) {
  if (!bytes || isNaN(bytes)) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }
  return (bytes / 1024).toFixed(1) + ' KB';
}
let webpSupported = null;

function isWebpSupported() {
  if (webpSupported === null) {
    try {
      const canvas = document.createElement('canvas');
      webpSupported = canvas
        .toDataURL('image/webp')
        .startsWith('data:image/webp');
    } catch {
      webpSupported = false;
    }
  }
  return webpSupported;
}

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file);
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Could not load image'));
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function convertToWebP(file) {
  if (
    !isWebpSupported() ||
    !file ||
    !file.type ||
    !file.type.startsWith('image/')
  ) {
    return file;
  }
  try {
    const source = await decodeImage(file);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = source.width;
      canvas.height = source.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(source, 0, 0);
      const blob = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), 10000);
        canvas.toBlob((b) => {
          clearTimeout(timer);
          resolve(b);
        }, 'image/webp', 0.82);
      });
      if (!blob || blob.type !== 'image/webp') return file;
      const baseName = file.name.replace(/\.[^.]+$/, '') || file.name;
      return new File([blob], `${baseName}.webp`, { type: 'image/webp' });
    } finally {
      if (typeof source.close === 'function') source.close();
    }
  } catch {
    return file;
  }
}

export default function RequestForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isEditing = Boolean(id);
  const isPublic = !user;
  const canSearchByName = Boolean(user && user.role !== 'requester');

  const [modules, setModules] = useState([]);
  const [types, setTypes] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [sendingAnimation, setSendingAnimation] = useState(false);
  const [error, setError] = useState('');
  const [submittedTicket, setSubmittedTicket] = useState(null);

  // Dynamic Stepper State
  const [currentStep, setCurrentStep] = useState(1);
  const [copiedTicket, setCopiedTicket] = useState(false);
  const [isDragOverScreenshot, setIsDragOverScreenshot] = useState(false);
  const [isDragOverDocument, setIsDragOverDocument] = useState(false);

  const handleCopyTicketCode = () => {
    if (submittedTicket?.ticket_code) {
      navigator.clipboard.writeText(submittedTicket.ticket_code);
      setCopiedTicket(true);
      setTimeout(() => setCopiedTicket(false), 3000);
    }
  };

  // Form Validation & Touched State
  const [touched, setTouched] = useState({});
  const [attemptedNext, setAttemptedNext] = useState({});

  const [form, setForm] = useState({
    cedula: '',
    nombre: '',
    apellido: '',
    applicantEmail: '',
    departmentId: '',
    telefono: '',
    moduleId: '',
    requestTypeId: '',
    priority: 'media',
    processDescription: '',
    currentBehavior: '',
    expectedBehavior: '',
    extension: '',
    equipmentType: '',
    equipmentDetail: '',
  });
  const [personaFound, setPersonaFound] = useState(false);
  const [personaLoading, setPersonaLoading] = useState(false);

  // Autocompletado por nombre o cédula (solo para administradores / personal interno)
  const [requesterResults, setRequesterResults] = useState([]);
  const [requesterSearchLoading, setRequesterSearchLoading] = useState(false);
  const [showRequesterDropdown, setShowRequesterDropdown] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const requesterSearchSeqRef = useRef(0);
  const justSelectedRef = useRef(false);
  const cedulaContainerRef = useRef(null);

  // Notification state for upload feedback
  const [uploadNotice, setUploadNotice] = useState(null);

  const showUploadNotice = (message, type = 'error') => {
    setUploadNotice({ message, type });
    setTimeout(() => {
      setUploadNotice((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  // Adjuntos
  const [screenshots, setScreenshots] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [convertingCount, setConvertingCount] = useState(0);
  const liveUrlsRef = useRef(new Set());

  // Visores Modales
  const [pdfPreviewModal, setPdfPreviewModal] = useState(null);
  const [imagePreviewModal, setImagePreviewModal] = useState(null);

  // Escuchar evento Paste (Ctrl+V) para capturas de pantalla
  useEffect(() => {
    if (currentStep !== 3 || isEditing) return;

    const handlePaste = (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      const pastedImages = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const ext = blob.type.split('/')[1] || 'png';
            const file = new File(
              [blob],
              `captura_pegada_${Date.now()}.${ext}`,
              { type: blob.type }
            );
            pastedImages.push(file);
          }
        }
      }

      if (pastedImages.length > 0) {
        e.preventDefault();
        addScreenshotFiles(pastedImages);
        showUploadNotice(`¡${pastedImages.length} captura(s) pegada(s) desde el portapapeles!`, 'success');
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [currentStep, isEditing]);

  // Cargar Módulos, Tipos de Solicitud y Departamentos al iniciar
  useEffect(() => {
    if (isPublic) {
      getPublicModules().then(setModules).catch(() => {});
      getPublicRequestTypes().then(setTypes).catch(() => {});
      getPublicDepartments().then(setDepartments).catch(() => {});
    } else {
      getModules().then(setModules).catch(() => {});
      getRequestTypes().then(setTypes).catch(() => {});
      getDepartments().then(setDepartments).catch(() => {});
    }

    if (id && user) {
      getRequest(id)
        .then((data) => {
          const r = data.request;
          setForm({
            cedula: '',
            nombre: '',
            apellido: '',
            applicantEmail: '',
            departmentId: r.department_id || '',
            moduleId: r.module_id,
            requestTypeId: r.request_type_id,
            priority: r.priority,
            processDescription: r.process_description || '',
            currentBehavior: r.current_behavior || '',
            expectedBehavior: r.expected_behavior || '',
            extension: r.extension || '',
            equipmentType: '',
            equipmentDetail: r.equipment || '',
          });
        })
        .catch(() => navigate('/solicitud'));
    }
  }, [id, isPublic, user, navigate]);

  // Limpieza de URLs creadas
  useEffect(() => {
    return () => {
      liveUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      liveUrlsRef.current.clear();
    };
  }, []);

  // Búsqueda con debounce por nombre o cédula para administradores
  useEffect(() => {
    if (!canSearchByName || !showRequesterDropdown) return;
    const term = form.cedula.trim();
    if (term.length < 2) {
      setRequesterResults([]);
      setRequesterSearchLoading(false);
      return;
    }

    const seq = ++requesterSearchSeqRef.current;
    setRequesterSearchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const list = await searchRequesters(term);
        if (seq !== requesterSearchSeqRef.current) return;
        setRequesterResults(Array.isArray(list) ? list : []);
        setActiveSuggestionIdx(-1);
      } catch {
        if (seq !== requesterSearchSeqRef.current) return;
        setRequesterResults([]);
      } finally {
        if (seq === requesterSearchSeqRef.current) {
          setRequesterSearchLoading(false);
        }
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [canSearchByName, showRequesterDropdown, form.cedula]);

  // Cerrar dropdown al hacer clic fuera
  useEffect(() => {
    if (!showRequesterDropdown) return;
    const handleClickOutside = (e) => {
      if (cedulaContainerRef.current && !cedulaContainerRef.current.contains(e.target)) {
        setShowRequesterDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showRequesterDropdown]);

  // Validation functions with friendly non-technical Spanish messages
  const validateEmail = (email) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  };

  const getStep1ErrorsMap = () => {
    const errs = {};
    if (!form.cedula.trim()) {
      errs.cedula = 'Por favor ingresá tu Cédula de Identidad.';
    }
    if (!form.nombre.trim()) {
      errs.nombre = 'Por favor indicá tu Nombre.';
    }
    if (!form.apellido.trim()) {
      errs.apellido = 'Por favor indicá tu Apellido.';
    }
    if (!form.applicantEmail.trim()) {
      errs.applicantEmail = 'Por favor ingresá tu Correo Electrónico de contacto.';
    } else if (!validateEmail(form.applicantEmail)) {
      errs.applicantEmail = 'El correo no tiene un formato válido (ejemplo: tu.nombre@gobernacion.gob.ve).';
    }
    if (!form.departmentId) {
      errs.departmentId = 'Por favor seleccioná tu Departamento o Dirección de origen.';
    }
    return errs;
  };

  const isServiceTech = String(form.requestTypeId) === '8';
  const isOtherEquipment = form.equipmentType === EQUIPMENT_OTHER_VALUE;

  const getStep2ErrorsMap = () => {
    const errs = {};
    if (!form.moduleId && !isServiceTech) {
      errs.moduleId = 'Seleccioná el Módulo o Sistema donde ocurrió la falla o necesidad.';
    }
    if (!form.requestTypeId) {
      errs.requestTypeId = 'Seleccioná el Tipo de Solicitud (ej: Falla de sistema, Solicitud de cambio).';
    }
    return errs;
  };

  const getStep3ErrorsMap = () => {
    const errs = {};
    const pLen = form.processDescription.trim().length;

    if (isServiceTech) {
      if (!(form.equipmentType || '').trim()) {
        errs.equipmentType = 'Seleccione el equipo que necesita reparación.';
      }
      if (isOtherEquipment && !(form.equipmentDetail || '').trim()) {
        errs.equipmentDetail = 'Especifique el equipo que necesita reparación.';
      }
      if (pLen < 10) {
        errs.processDescription = `Describa el problema del equipo (faltan ${10 - pLen} caracteres para llegar al mínimo de 10).`;
      }
      return errs;
    }

    if (pLen < 10) {
      errs.processDescription = `Explicá qué trámite estabas haciendo (te faltan ${10 - pLen} caracteres para llegar al mínimo de 10).`;
    }
    const cLen = form.currentBehavior.trim().length;
    if (cLen < 10) {
      errs.currentBehavior = `Describí qué error o problema te muestra el sistema (te faltan ${10 - cLen} caracteres para llegar al mínimo de 10).`;
    }
    const eLen = form.expectedBehavior.trim().length;
    if (eLen < 10) {
      errs.expectedBehavior = `Explicá qué esperabas que hiciera el sistema (te faltan ${10 - eLen} caracteres para llegar al mínimo de 10).`;
    }
    return errs;
  };

  const step1Errors = getStep1ErrorsMap();
  const step2Errors = getStep2ErrorsMap();
  const step3Errors = getStep3ErrorsMap();

  const isStep1Valid = Object.keys(step1Errors).length === 0;
  const isStep2Valid = Object.keys(step2Errors).length === 0;
  const isStep3Valid = Object.keys(step3Errors).length === 0;

  const isValid = isStep1Valid && isStep2Valid && isStep3Valid && !isEditing;

  function handleChange(e) {
    const { name, value, type } = e.target;
    let val;
    if (type === 'email' || name === 'priority') {
      val = value.toLocaleLowerCase();
    } else if (name === 'equipmentType') {
      val = value;
    } else {
      val = value.toLocaleUpperCase();
    }
    setForm((prev) => ({ ...prev, [name]: val }));
  }

  function handleCedulaInputChange(e) {
    handleChange(e);
    if (personaFound) setPersonaFound(false);
    if (canSearchByName) {
      setShowRequesterDropdown(true);
      setActiveSuggestionIdx(-1);
    }
  }

  function handleSelectRequester(item) {
    justSelectedRef.current = true;
    setTimeout(() => {
      justSelectedRef.current = false;
    }, 200);

    setForm((prev) => ({
      ...prev,
      cedula: (item.cedula || '').toLocaleUpperCase(),
      nombre: (item.nombre || '').toLocaleUpperCase(),
      apellido: (item.apellido || '').toLocaleUpperCase(),
      applicantEmail: (item.email || prev.applicantEmail || '').toLocaleLowerCase(),
      departmentId: item.department_id ? String(item.department_id) : prev.departmentId,
      telefono: item.telefono || prev.telefono,
      extension: item.extension || prev.extension,
    }));
    setPersonaFound(Boolean(item.cedula));
    setShowRequesterDropdown(false);
    setRequesterResults([]);
    setActiveSuggestionIdx(-1);
  }

  function handleCedulaKeyDown(e) {
    if (!canSearchByName || !showRequesterDropdown || requesterResults.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev + 1) % requesterResults.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev <= 0 ? requesterResults.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
      e.preventDefault();
      handleSelectRequester(requesterResults[activeSuggestionIdx]);
    } else if (e.key === 'Escape') {
      setShowRequesterDropdown(false);
    }
  }

  async function handleCedulaBlur(e) {
    if (justSelectedRef.current) return;
    const cedula = e.target.value.trim().toUpperCase();
    if (!cedula) return;
    // Si el administrador escribió un nombre (sin dígitos) y salió del campo sin seleccionar,
    // no sobreescribir los campos con una búsqueda exacta de cédula
    if (canSearchByName && !/\d/.test(cedula)) return;

    setPersonaLoading(true);
    try {
      const persona = await getPersona(cedula);
      if (persona) {
        setForm((prev) => ({
          ...prev,
          cedula: persona.cedula || cedula,
          nombre: persona.nombre || '',
          apellido: persona.apellido || '',
          applicantEmail: persona.email || prev.applicantEmail,
          departmentId: persona.department_id ? String(persona.department_id) : prev.departmentId,
          telefono: persona.telefono || prev.telefono,
        }));
        setPersonaFound(true);
      } else {
        setForm((prev) => ({ ...prev, cedula, nombre: '', apellido: '' }));
        setPersonaFound(false);
      }
    } catch {
      setForm((prev) => ({ ...prev, cedula, nombre: '', apellido: '' }));
      setPersonaFound(false);
    } finally {
      setPersonaLoading(false);
    }
  }

  // Manejo de Capturas
  const addScreenshotFiles = (filesList) => {
    const rawFiles = Array.from(filesList);
    if (!rawFiles.length) return;

    let rejectedType = 0;
    let oversized = 0;

    const validFiles = rawFiles.filter((f) => {
      const isImg = f.type.startsWith('image/') || ALLOWED_IMAGE_TYPES.includes(f.type);
      if (!isImg) {
        rejectedType++;
        return false;
      }
      if (f.size > MAX_FILE_SIZE_BYTES) {
        oversized++;
        return false;
      }
      return true;
    });

    if (oversized > 0) {
      showUploadNotice(`Se ignoraron ${oversized} imagen(es) por superar el tamaño máximo de 50 MB.`, 'error');
    }
    if (rejectedType > 0 && oversized === 0) {
      showUploadNotice(`Se ignoraron ${rejectedType} archivo(s) que no son imágenes válidas (JPG, PNG, WebP, GIF).`, 'warning');
    }

    if (!validFiles.length) return;

    setScreenshots((prev) => {
      const availableSpace = MAX_SCREENSHOTS - prev.length;
      if (availableSpace <= 0) {
        showUploadNotice('Alcanzaste el límite máximo de 5 capturas de pantalla.', 'warning');
        return prev;
      }

      const filesToAdd = validFiles.slice(0, availableSpace);
      if (validFiles.length > availableSpace) {
        showUploadNotice(`Se agregaron solo ${availableSpace} captura(s) para no superar el límite de 5.`, 'warning');
      }

      const newItems = filesToAdd.map((file) => {
        const previewUrl = URL.createObjectURL(file);
        liveUrlsRef.current.add(previewUrl);
        return {
          file,
          previewUrl,
          name: file.name,
          size: formatBytes(file.size),
          type: file.type,
          isConverting: true,
        };
      });

      filesToAdd.forEach((file) => {
        setConvertingCount((count) => count + 1);
        convertToWebP(file)
          .then((converted) => {
            setScreenshots((current) =>
              current.map((item) =>
                item.file === file ? { ...item, file: converted, size: formatBytes(converted.size), isConverting: false } : item
              )
            );
          })
          .catch(() => {
            setScreenshots((current) =>
              current.map((item) => (item.file === file ? { ...item, isConverting: false } : item))
            );
          })
          .finally(() => {
            setConvertingCount((count) => Math.max(0, count - 1));
          });
      });

      return [...prev, ...newItems];
    });
  };

  const handleScreenshotChange = (e) => {
    if (e.target.files?.length) {
      addScreenshotFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleScreenshotDrop = (e) => {
    e.preventDefault();
    setIsDragOverScreenshot(false);
    if (!e.dataTransfer.files?.length) return;
    const droppedFiles = Array.from(e.dataTransfer.files);

    const images = droppedFiles.filter((f) => f.type.startsWith('image/'));
    const docs = droppedFiles.filter((f) => !f.type.startsWith('image/'));

    if (images.length) addScreenshotFiles(images);
    if (docs.length) {
      addDocumentFiles(docs);
      showUploadNotice('Se clasificaron automáticamente los documentos en Documentos de Soporte.', 'info');
    }
  };

  const removeScreenshot = (index) => {
    setScreenshots((prev) => {
      const { previewUrl } = prev[index];
      liveUrlsRef.current.delete(previewUrl);
      URL.revokeObjectURL(previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  };

  // Manejo de Documentos
  const addDocumentFiles = (filesList) => {
    const rawFiles = Array.from(filesList);
    if (!rawFiles.length) return;

    let rejectedType = 0;
    let oversized = 0;

    const validFiles = rawFiles.filter((f) => {
      const ext = '.' + f.name.split('.').pop().toLowerCase();
      const isValidDoc = ALLOWED_DOC_MIMES.includes(f.type) || ALLOWED_DOC_EXTENSIONS.includes(ext);
      if (!isValidDoc) {
        rejectedType++;
        return false;
      }
      if (f.size > MAX_FILE_SIZE_BYTES) {
        oversized++;
        return false;
      }
      return true;
    });

    if (oversized > 0) {
      showUploadNotice(`Se ignoraron ${oversized} documento(s) por superar el tamaño máximo de 50 MB.`, 'error');
    }
    if (rejectedType > 0 && oversized === 0) {
      showUploadNotice(`Se ignoraron ${rejectedType} archivo(s) no permitidos. Solo se admiten PDF, Excel (.xlsx, .xls) y CSV.`, 'warning');
    }

    if (!validFiles.length) return;

    setDocuments((prev) => {
      const availableSpace = MAX_DOCUMENTS - prev.length;
      if (availableSpace <= 0) {
        showUploadNotice('Alcanzaste el límite máximo de 5 documentos de soporte.', 'warning');
        return prev;
      }

      const filesToAdd = validFiles.slice(0, availableSpace);
      if (validFiles.length > availableSpace) {
        showUploadNotice(`Se agregaron solo ${availableSpace} documento(s) para no superar el límite de 5.`, 'warning');
      }

      const newItems = filesToAdd.map((file) => {
        const previewUrl = URL.createObjectURL(file);
        liveUrlsRef.current.add(previewUrl);
        return {
          file,
          name: file.name,
          size: formatBytes(file.size),
          type: file.type || (file.name.endsWith('.pdf') ? 'application/pdf' : 'text/csv'),
          previewUrl,
        };
      });

      return [...prev, ...newItems];
    });
  };

  const handleDocumentChange = (e) => {
    if (e.target.files?.length) {
      addDocumentFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDocumentDrop = (e) => {
    e.preventDefault();
    setIsDragOverDocument(false);
    if (!e.dataTransfer.files?.length) return;
    const droppedFiles = Array.from(e.dataTransfer.files);

    const images = droppedFiles.filter((f) => f.type.startsWith('image/'));
    const docs = droppedFiles.filter((f) => !f.type.startsWith('image/'));

    if (docs.length) addDocumentFiles(docs);
    if (images.length) {
      addScreenshotFiles(images);
      showUploadNotice('Las imágenes arrastradas se agregaron automáticamente en Capturas de Pantalla.', 'info');
    }
  };

  const removeDocument = (index) => {
    setDocuments((prev) => {
      const { previewUrl } = prev[index];
      liveUrlsRef.current.delete(previewUrl);
      URL.revokeObjectURL(previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleBlur = (e) => {
    const { name } = e.target;
    if (name) {
      setTouched((prev) => ({ ...prev, [name]: true }));
    }
  };

  const handleStepTabClick = (targetStep) => {
    if (targetStep === 1) {
      setCurrentStep(1);
      return;
    }
    if (targetStep === 2) {
      if (!isStep1Valid) {
        setAttemptedNext((prev) => ({ ...prev, 1: true }));
        setTouched((prev) => ({
          ...prev,
          cedula: true,
          nombre: true,
          apellido: true,
          applicantEmail: true,
          departmentId: true,
        }));
        return;
      }
      setCurrentStep(2);
    }
    if (targetStep === 3) {
      if (!isStep1Valid) {
        setCurrentStep(1);
        setAttemptedNext((prev) => ({ ...prev, 1: true }));
        setTouched((prev) => ({
          ...prev,
          cedula: true,
          nombre: true,
          apellido: true,
          applicantEmail: true,
          departmentId: true,
        }));
        return;
      }
      if (!isStep2Valid) {
        setCurrentStep(2);
        setAttemptedNext((prev) => ({ ...prev, 2: true }));
        setTouched((prev) => ({
          ...prev,
          moduleId: true,
          requestTypeId: true,
        }));
        return;
      }
      setCurrentStep(3);
    }
  };

  const handleInsertTemplate = (field, text) => {
    setForm((prev) => ({
      ...prev,
      [field]: prev[field] ? `${prev[field]}\n${text}` : text,
    }));
  };

  const handleNextStep = () => {
    if (currentStep === 1) {
      if (!isStep1Valid) {
        setAttemptedNext((prev) => ({ ...prev, 1: true }));
        setTouched((prev) => ({
          ...prev,
          cedula: true,
          nombre: true,
          apellido: true,
          applicantEmail: true,
          departmentId: true,
        }));
        return;
      }
      setCurrentStep(2);
    } else if (currentStep === 2) {
      if (!isStep2Valid) {
        setAttemptedNext((prev) => ({ ...prev, 2: true }));
        setTouched((prev) => ({
          ...prev,
          moduleId: true,
          requestTypeId: true,
        }));
        return;
      }
      setCurrentStep(3);
    }
  };

  const handlePrevStep = () => {
    if (currentStep > 1) setCurrentStep((prev) => prev - 1);
  };

  async function handleSubmit(e) {
    e.preventDefault();
    if (isEditing) return;

    if (!isStep1Valid) {
      setCurrentStep(1);
      setAttemptedNext((prev) => ({ ...prev, 1: true }));
      setTouched((prev) => ({
        ...prev,
        cedula: true,
        nombre: true,
        apellido: true,
        applicantEmail: true,
        departmentId: true,
      }));
      return;
    }

    if (!isStep2Valid) {
      setCurrentStep(2);
      setAttemptedNext((prev) => ({ ...prev, 2: true }));
      setTouched((prev) => ({
        ...prev,
        moduleId: true,
        requestTypeId: true,
      }));
      return;
    }

    if (!isStep3Valid) {
      setAttemptedNext((prev) => ({ ...prev, 3: true }));
      setTouched((prev) => ({
        ...prev,
        equipmentType: true,
        equipmentDetail: true,
        processDescription: true,
        currentBehavior: true,
        expectedBehavior: true,
      }));
      return;
    }

    if (convertingCount > 0) {
      showUploadNotice('Por favor aguardá a que finalice la optimización de imágenes antes de enviar.', 'warning');
      return;
    }

    setSubmitting(true);
    setSendingAnimation(true);
    setError('');

    try {
      const fd = new FormData();
      fd.append('cedula', form.cedula);
      fd.append('nombre', form.nombre);
      fd.append('apellido', form.apellido);
      fd.append('applicantEmail', form.applicantEmail);
      fd.append('departmentId', form.departmentId);
      fd.append('moduleId', isServiceTech ? '' : form.moduleId);
      fd.append('requestTypeId', form.requestTypeId);
      fd.append('priority', form.priority);
      fd.append('processDescription', form.processDescription);
      fd.append('currentBehavior', isServiceTech ? '' : form.currentBehavior);
      fd.append('expectedBehavior', isServiceTech ? '' : form.expectedBehavior);
      if (form.extension) fd.append('extension', form.extension);
      if (isServiceTech) {
        const equipmentValue = formatEquipmentValue(form.equipmentType, form.equipmentDetail);
        if (equipmentValue) fd.append('equipment', equipmentValue);
      }

      for (const item of screenshots) fd.append('screenshots', item.file);
      for (const item of documents) fd.append('documents', item.file);

      const result = await createPublicRequest(fd);

      // Mantener la animación visible al menos 2.5 segundos para una experiencia fluida
      const minDelay = new Promise((resolve) => setTimeout(resolve, 2500));
      const apiCall = Promise.resolve(result);
      const [, finalResult] = await Promise.all([minDelay, apiCall]);

      setSendingAnimation(false);
      setSubmittedTicket(finalResult.request);
    } catch (err) {
      setSendingAnimation(false);
      setError(err.response?.data?.error || 'Error al enviar la solicitud. Intente nuevamente.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetNew() {
    screenshots.forEach((item) => {
      liveUrlsRef.current.delete(item.previewUrl);
      URL.revokeObjectURL(item.previewUrl);
    });
    documents.forEach((item) => {
      liveUrlsRef.current.delete(item.previewUrl);
      URL.revokeObjectURL(item.previewUrl);
    });

    setSubmittedTicket(null);
    setCurrentStep(1);
    setForm({
      cedula: '',
      nombre: '',
      apellido: '',
      applicantEmail: '',
      departmentId: '',
      telefono: '',
      moduleId: '',
      requestTypeId: '',
      priority: 'media',
      processDescription: '',
      currentBehavior: '',
      expectedBehavior: '',
      extension: '',
      equipmentType: '',
      equipmentDetail: '',
    });
    setPersonaFound(false);
    setScreenshots([]);
    setDocuments([]);
    setTouched({});
    setAttemptedNext({});
  }

  const canSubmit = !isEditing && isValid && !submitting;

  return (
    <div className="request-form-shell">
      {isPublic && <PublicHeader />}

      {/* ── Overlay de Animación de Envío ────────────────── */}
      {sendingAnimation && (
        <div className="sending-overlay" role="alert" aria-live="assertive">
          <div className="sending-overlay-content">
            <LetterSendingAnimation />
            <h2 className="sending-title">Enviando tu solicitud...</h2>
            <p className="sending-subtitle">Por favor no cierres esta ventana</p>
            <div className="sending-dots">
              <span className="sending-dot" />
              <span className="sending-dot" />
              <span className="sending-dot" />
            </div>
          </div>
        </div>
      )}

      <div className="request-form-page">
        {submittedTicket ? (
          <div className="request-form request-form-success" role="status" aria-live="polite">
            <LetterSendingAnimation ticketCode={submittedTicket.ticket_code} />
            <h1 className="success-title">¡Solicitud Registrada con Éxito!</h1>
            <p className="success-text">
              Tu solicitud fue recibida correctamente y ha sido asignada al equipo de Desarrollo de Sistemas para su revisión.
            </p>

            <div className="success-ticket-box">
              <span className="success-ticket-label">Código de Seguimiento</span>
              <div className="success-ticket-code">{submittedTicket.ticket_code}</div>
              <button
                type="button"
                className="btn-copy-ticket"
                onClick={handleCopyTicketCode}
                aria-label="Copiar código de ticket"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.375rem', justifyContent: 'center' }}
              >
                {copiedTicket ? (
                  <><Check size={14} /> Copiado al portapapeles</>
                ) : (
                  <>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                    Copiar Código
                  </>
                )}
              </button>
            </div>

            <div className="success-messages">
              <div className="success-message-thanks">
                <span className="success-msg-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
                </span>
                <p>Gracias por utilizar el sistema de solicitudes de la Dirección de Sistemas e Información.</p>
              </div>
              <div className="success-message-attention">
                <span className="success-msg-icon">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
                </span>
                <p>Su requerimiento será atendido a la brevedad por el equipo especializado. Recibirá una notificación con el avance de su solicitud.</p>
              </div>
            </div>

            <div className="success-actions">
              <button className="btn btn-primary" onClick={handleResetNew}>
                Enviar otra solicitud
              </button>
              {isPublic ? (
                <button className="btn btn-outline" onClick={() => navigate('/buscar')}>
                  Ir a buscar mi solicitud
                </button>
              ) : (
                <button className="btn btn-outline" onClick={() => navigate(`/requests/${submittedTicket.request_id}`)}>
                  Ver mi solicitud
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <header className="page-header form-page-header">
              <div>
                <h1>
                  {isEditing ? 'Editar Solicitud' : 'Nueva Solicitud de Servicio / Reporte'}
                </h1>
                <p className="page-subtitle form-page-subtitle">
                  {isPublic
                    ? 'Completá los 3 pasos a continuación para enviar tu requerimiento al equipo de Sistemas.'
                    : 'Ingresá el detalle técnico de la solicitud interna.'}
                </p>
              </div>
            </header>

            {/* Visual Stepper / Wizard Tabs */}
            <nav className="stepper-nav" aria-label="Pasos de la solicitud">
              <div className="stepper-progress-bar-bg">
                <div
                  className="stepper-progress-bar-fill"
                  style={{ width: `${((currentStep - 1) / 2) * 100}%` }}
                />
              </div>

              <button
                type="button"
                className={`step-tab ${currentStep === 1 ? 'is-active' : ''} ${
                  isStep1Valid ? 'is-completed' : ''
                }`}
                onClick={() => handleStepTabClick(1)}
                aria-current={currentStep === 1 ? 'step' : undefined}
              >
                <div className="step-badge">
                  {isStep1Valid ? <Check size={14} strokeWidth={3} /> : '1'}
                </div>
                <div className="step-label">
                  <span className="step-title">1. Solicitante</span>
                  <span className="step-sub">Datos de contacto</span>
                </div>
              </button>

              <button
                type="button"
                className={`step-tab ${currentStep === 2 ? 'is-active' : ''} ${
                  isStep2Valid ? 'is-completed' : ''
                }`}
                onClick={() => handleStepTabClick(2)}
                aria-current={currentStep === 2 ? 'step' : undefined}
              >
                <div className="step-badge">
                  {isStep2Valid ? <Check size={14} strokeWidth={3} /> : '2'}
                </div>
                <div className="step-label">
                  <span className="step-title">2. Clasificación</span>
                  <span className="step-sub">Módulo y tipo</span>
                </div>
              </button>

              <button
                type="button"
                className={`step-tab ${currentStep === 3 ? 'is-active' : ''} ${
                  isStep3Valid ? 'is-completed' : ''
                }`}
                onClick={() => handleStepTabClick(3)}
                aria-current={currentStep === 3 ? 'step' : undefined}
              >
                <div className="step-badge">
                  {isStep3Valid ? <Check size={14} strokeWidth={3} /> : '3'}
                </div>
                <div className="step-label">
                  <span className="step-title">3. Detalle y Evidencias</span>
                  <span className="step-sub">Explicación y archivos</span>
                </div>
              </button>
            </nav>

            {error && (
              <div className="alert alert-error" role="alert">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <AlertTriangle size={15} /> {error}
                </span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="request-form" noValidate>
              {/* PASO 1: DATOS DEL SOLICITANTE */}
              {currentStep === 1 && (
                <section className="form-section fade-in-step" aria-labelledby="step1-heading">
                  <h2 id="step1-heading">
                    <span className="section-icon"><User size={18} /></span> Datos del Solicitante
                  </h2>
                  <p className="section-desc">
                    Identificate con tu Cédula de Identidad para verificar tus datos institucionales.
                  </p>

                  {attemptedNext[1] && !isStep1Valid && (
                    <div className="validation-error-alert" role="alert">
                      <div className="validation-alert-header">
                        <span className="validation-alert-icon"><AlertTriangle size={16} /></span>
                        <strong>Para avanzar al Paso 2, por favor completá los siguientes datos:</strong>
                      </div>
                      <ul className="validation-alert-list">
                        {Object.values(step1Errors).map((msg, idx) => (
                          <li key={idx}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="form-row">
                    <div className="form-group" ref={cedulaContainerRef}>
                      <label htmlFor="cedula">
                        {canSearchByName ? 'Cédula de Identidad (o buscar por nombre) *' : 'Cédula de Identidad *'}
                      </label>
                      <div className="requester-autocomplete-wrap">
                        <div className="cedula-row">
                          <input
                            id="cedula"
                            type="text"
                            name="cedula"
                            value={form.cedula}
                            onChange={handleCedulaInputChange}
                            onKeyDown={handleCedulaKeyDown}
                            onFocus={() => {
                              if (canSearchByName && form.cedula.trim().length >= 2) {
                                setShowRequesterDropdown(true);
                              }
                            }}
                            onBlur={(e) => {
                              handleBlur(e);
                              handleCedulaBlur(e);
                            }}
                            placeholder={canSearchByName ? 'Ej: V-12345678 o escribí un nombre...' : 'Ej: V-12345678'}
                            autoComplete="off"
                            required
                            aria-required="true"
                            aria-describedby="cedula-status"
                            aria-expanded={canSearchByName ? showRequesterDropdown : undefined}
                            aria-autocomplete={canSearchByName ? 'list' : undefined}
                            className={`cedula-input ${(touched.cedula || attemptedNext[1]) && step1Errors.cedula ? 'input-error' : ''}`}
                          />
                          <div id="cedula-status" role="status" aria-live="polite">
                            {(personaLoading || requesterSearchLoading) && (
                              <span className="persona-status-loading">
                                <span className="spinner-icon"><Loader2 size={13} className="spin-icon" /></span> Buscando...
                              </span>
                            )}
                            {!personaLoading && !requesterSearchLoading && personaFound && (
                              <span className="persona-badge persona-badge-found" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                <Check size={12} strokeWidth={2.5} /> Verificada
                              </span>
                            )}
                            {!personaLoading && !requesterSearchLoading && !personaFound && form.cedula.trim() !== '' && (!canSearchByName || /\d/.test(form.cedula)) && (
                              <span className="persona-badge persona-badge-new">
                                Nueva Persona
                              </span>
                            )}
                          </div>
                        </div>

                        {canSearchByName && showRequesterDropdown && form.cedula.trim().length >= 2 && (
                          <div className="requester-dropdown" role="listbox" aria-label="Resultados de búsqueda de solicitantes">
                            {requesterSearchLoading && requesterResults.length === 0 ? (
                              <div className="requester-dropdown-empty">Buscando usuarios...</div>
                            ) : requesterResults.length === 0 ? (
                              <div className="requester-dropdown-empty">No se encontraron coincidencias</div>
                            ) : (
                              requesterResults.map((item, idx) => (
                                <button
                                  key={`${item.cedula || 'noced'}-${item.email || idx}`}
                                  type="button"
                                  role="option"
                                  aria-selected={idx === activeSuggestionIdx}
                                  className={`requester-dropdown-item ${idx === activeSuggestionIdx ? 'is-active' : ''}`}
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleSelectRequester(item);
                                  }}
                                >
                                  <div className="requester-item-top">
                                    <span className="requester-item-name">
                                      {item.full_name || `${item.nombre} ${item.apellido}`.trim()}
                                    </span>
                                    <span className="requester-item-cedula">
                                      {item.cedula || 'Sin cédula'}
                                    </span>
                                  </div>
                                  <div className="requester-item-meta">
                                    {item.email && <span>{item.email}</span>}
                                    {item.email && item.department_name && <span>·</span>}
                                    {item.department_name && <span>{item.department_name}</span>}
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                      {canSearchByName && (
                        <span className="field-help">Podés escribir la cédula o el nombre/apellido del solicitante para autocompletar sus datos.</span>
                      )}
                      {(touched.cedula || attemptedNext[1]) && step1Errors.cedula && (
                        <span className="field-error-text"><AlertTriangle size={13} /> {step1Errors.cedula}</span>
                      )}
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="nombre">Nombre *</label>
                      <input
                        id="nombre"
                        type="text"
                        name="nombre"
                        value={form.nombre}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        placeholder="Nombre completo"
                        required
                        aria-required="true"
                        readOnly={isPublic && personaFound}
                        className={`${personaFound ? 'form-input-found' : ''} ${(touched.nombre || attemptedNext[1]) && step1Errors.nombre ? 'input-error' : ''}`}
                      />
                      {(touched.nombre || attemptedNext[1]) && step1Errors.nombre && (
                        <span className="field-error-text"><AlertTriangle size={13} /> {step1Errors.nombre}</span>
                      )}
                    </div>
                    <div className="form-group">
                      <label htmlFor="apellido">Apellido *</label>
                      <input
                        id="apellido"
                        type="text"
                        name="apellido"
                        value={form.apellido}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        placeholder="Apellido completo"
                        required
                        aria-required="true"
                        readOnly={isPublic && personaFound}
                        className={`${personaFound ? 'form-input-found' : ''} ${(touched.apellido || attemptedNext[1]) && step1Errors.apellido ? 'input-error' : ''}`}
                      />
                      {(touched.apellido || attemptedNext[1]) && step1Errors.apellido && (
                        <span className="field-error-text"><AlertTriangle size={13} /> {step1Errors.apellido}</span>
                      )}
                    </div>
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="applicantEmail">Correo Electrónico de Contacto *</label>
                      <input
                        id="applicantEmail"
                        type="email"
                        name="applicantEmail"
                        value={form.applicantEmail}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        placeholder="ejemplo@gobernacion.gob.ve"
                        required
                        aria-required="true"
                        className={(touched.applicantEmail || attemptedNext[1]) && step1Errors.applicantEmail ? 'input-error' : undefined}
                      />
                      {(touched.applicantEmail || attemptedNext[1]) && step1Errors.applicantEmail && (
                        <span className="field-error-text"><AlertTriangle size={13} /> {step1Errors.applicantEmail}</span>
                      )}
                    </div>
                    <div className="form-group">
                      <label htmlFor="departmentId">Departamento / Dirección de Origen *</label>
                      <select
                        id="departmentId"
                        name="departmentId"
                        value={form.departmentId}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        required
                        aria-required="true"
                        className={(touched.departmentId || attemptedNext[1]) && step1Errors.departmentId ? 'input-error' : undefined}
                      >
                        <option value="">-- Seleccionar departamento --</option>
                        {departments.map((d) => (
                          <option key={d.department_id} value={d.department_id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                      {(touched.departmentId || attemptedNext[1]) && step1Errors.departmentId && (
                        <span className="field-error-text"><AlertTriangle size={13} /> {step1Errors.departmentId}</span>
                      )}
                    </div>
                    <div className="form-group">
                      <label htmlFor="extension">Extensión Telefónica</label>
                      <input
                        type="text"
                        id="extension"
                        name="extension"
                        value={form.extension}
                        onChange={handleChange}
                        placeholder="Ej: 2842"
                        className="input"
                      />
                      <span className="field-help">Opcional — requerido para Servicio Técnico</span>
                    </div>
                  </div>

                  <div className="step-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-next-step"
                      onClick={handleNextStep}
                    >
                      Continuar a Clasificación →
                    </button>
                  </div>
                </section>
              )}

              {/* PASO 2: CLASIFICACIÓN DE LA SOLICITUD */}
              {currentStep === 2 && (
                <section className="form-section fade-in-step" aria-labelledby="step2-heading">
                  <h2 id="step2-heading">
                    <span className="section-icon"><ClipboardList size={18} /></span> Clasificación de la Solicitud
                  </h2>
                  <p className="section-desc">
                    Indicá qué sistema o módulo presenta el problema o requiere mejoras.
                  </p>

                  {attemptedNext[2] && !isStep2Valid && (
                    <div className="validation-error-alert" role="alert">
                      <div className="validation-alert-header">
                        <span className="validation-alert-icon"><AlertTriangle size={16} /></span>
                        <strong>Para avanzar al Paso 3, seleccioná la información requerida:</strong>
                      </div>
                      <ul className="validation-alert-list">
                        {Object.values(step2Errors).map((msg, idx) => (
                          <li key={idx}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="requestTypeId">Tipo de Requerimiento *</label>
                      <select
                        id="requestTypeId"
                        name="requestTypeId"
                        value={form.requestTypeId}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        required
                        aria-required="true"
                        className={(touched.requestTypeId || attemptedNext[2]) && step2Errors.requestTypeId ? 'input-error' : undefined}
                      >
                        <option value="">-- Seleccionar tipo de solicitud --</option>
                        {types.map((t) => (
                          <option key={t.request_type_id} value={t.request_type_id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      {(touched.requestTypeId || attemptedNext[2]) && step2Errors.requestTypeId && (
                        <span className="field-error-text"><AlertTriangle size={13} /> {step2Errors.requestTypeId}</span>
                      )}
                    </div>

                    {!isServiceTech && (
                    <div className="form-group">
                      <label htmlFor="moduleId">Módulo / Sistema Afectado *</label>
                      <select
                        id="moduleId"
                        name="moduleId"
                        value={form.moduleId}
                        onChange={handleChange}
                        onBlur={handleBlur}
                        required
                        aria-required="true"
                        className={(touched.moduleId || attemptedNext[2]) && step2Errors.moduleId ? 'input-error' : undefined}
                      >
                        <option value="">-- Seleccionar módulo afectado --</option>
                        {modules.map((m) => (
                          <option key={m.module_id} value={m.module_id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                      {(touched.moduleId || attemptedNext[2]) && step2Errors.moduleId && (
                        <span className="field-error-text"><AlertTriangle size={13} /> {step2Errors.moduleId}</span>
                      )}
                    </div>
                    )}
                  </div>

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="priority">Nivel de Impacto / Prioridad</label>
                      <select
                        id="priority"
                        name="priority"
                        value={form.priority}
                        onChange={handleChange}
                      >
                        <option value="baja">Baja (Consulta / Cambio estético)</option>
                        <option value="media">Media (Inconveniente con alternativa)</option>
                        <option value="alta">Alta (Bloquea el trabajo diario)</option>
                      </select>
                    </div>
                  </div>

                  <div className="step-actions">
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={handlePrevStep}
                    >
                      ← Volver
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-next-step"
                      onClick={handleNextStep}
                    >
                      Continuar a Detalle y Evidencias →
                    </button>
                  </div>
                </section>
              )}

              {/* PASO 3: DETALLE Y EVIDENCIAS */}
              {currentStep === 3 && (
                <section className="form-section fade-in-step" aria-labelledby="step3-heading">
                  <h2 id="step3-heading">
                    <span className="section-icon"><FileText size={18} /></span> Detalle del Caso y Evidencias
                  </h2>
                  <p className="section-desc">
                    {isServiceTech
                      ? 'Indique el equipo afectado y describa el problema para que soporte técnico pueda atender su solicitud.'
                      : 'Explicá el contexto para que nuestro equipo pueda reproducir y resolver el requerimiento rápidamente.'}
                  </p>

                  {attemptedNext[3] && !isStep3Valid && (
                    <div className="validation-error-alert" role="alert">
                      <div className="validation-alert-header">
                        <span className="validation-alert-icon"><AlertTriangle size={16} /></span>
                        <strong>Para finalizar la solicitud, complete los detalles obligatorios:</strong>
                      </div>
                      <ul className="validation-alert-list">
                        {Object.values(step3Errors).map((msg, idx) => (
                          <li key={idx}>{msg}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {isServiceTech ? (
                    <>
                      <div className="form-row">
                        <div className="form-group">
                          <label htmlFor="equipmentType">¿Qué equipo necesita reparación? *</label>
                          <select
                            id="equipmentType"
                            name="equipmentType"
                            value={form.equipmentType}
                            onChange={handleChange}
                            onBlur={handleBlur}
                            required
                            aria-required="true"
                            className={(touched.equipmentType || attemptedNext[3]) && step3Errors.equipmentType ? 'input-error' : undefined}
                          >
                            <option value="">-- Seleccione un equipo --</option>
                            {EQUIPMENT_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                          {(touched.equipmentType || attemptedNext[3]) && step3Errors.equipmentType && (
                            <span className="field-error-text"><AlertTriangle size={13} /> {step3Errors.equipmentType}</span>
                          )}
                        </div>

                        <div className="form-group">
                          <label htmlFor="equipmentDetail">
                            {isOtherEquipment
                              ? 'Especifique el equipo *'
                              : 'Detalle del equipo (modelo, ubicación o serial)'}
                          </label>
                          <input
                            id="equipmentDetail"
                            type="text"
                            name="equipmentDetail"
                            value={form.equipmentDetail}
                            onChange={handleChange}
                            onBlur={handleBlur}
                            maxLength={150}
                            required={isOtherEquipment}
                            aria-required={isOtherEquipment}
                            placeholder={
                              isOtherEquipment
                                ? 'Ej: Proyector de sala de reuniones, serial o ubicación...'
                                : 'Ej: HP LaserJet Piso 3, serial o ubicación (opcional)'
                            }
                            className={(touched.equipmentDetail || attemptedNext[3]) && step3Errors.equipmentDetail ? 'input-error' : undefined}
                          />
                          {(touched.equipmentDetail || attemptedNext[3]) && step3Errors.equipmentDetail && (
                            <span className="field-error-text"><AlertTriangle size={13} /> {step3Errors.equipmentDetail}</span>
                          )}
                        </div>
                      </div>

                      <div className="form-group">
                        <label htmlFor="processDescription">Descripción del problema *</label>
                        <textarea
                          id="processDescription"
                          name="processDescription"
                          value={form.processDescription}
                          onChange={handleChange}
                          onBlur={handleBlur}
                          rows={4}
                          placeholder="Ej: La impresora del 3er piso no enciende o muestra atasco de papel..."
                          required
                          aria-required="true"
                          aria-describedby="desc-count"
                          className={(touched.processDescription || attemptedNext[3]) && step3Errors.processDescription ? 'input-error' : undefined}
                        />
                        <div className="textarea-footer">
                          <span id="desc-count" className={`char-count ${form.processDescription.trim().length >= 10 ? 'is-valid-count' : ''}`}>
                            {form.processDescription.trim().length} / 10 caracteres mín.
                          </span>
                        </div>
                        {(touched.processDescription || attemptedNext[3]) && step3Errors.processDescription && (
                          <span className="field-error-text"><AlertTriangle size={13} /> {step3Errors.processDescription}</span>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="form-group">
                        <label htmlFor="processDescription">
                          1. ¿Qué proceso administrativo o trámite estabas realizando? *
                        </label>
                        <textarea
                          id="processDescription"
                          name="processDescription"
                          value={form.processDescription}
                          onChange={handleChange}
                          onBlur={handleBlur}
                          rows={3}
                          placeholder='Ej: "Registro de nómina mensual" o "Generación de reporte trimestral de caja"...'
                          required
                          aria-required="true"
                          aria-describedby="desc-count"
                          className={(touched.processDescription || attemptedNext[3]) && step3Errors.processDescription ? 'input-error' : undefined}
                        />
                        <div className="textarea-footer">
                          <span id="desc-count" className={`char-count ${form.processDescription.length >= 10 ? 'is-valid-count' : ''}`}>
                            {form.processDescription.length} / 10 caracteres mín.
                          </span>
                        </div>
                        {(touched.processDescription || attemptedNext[3]) && step3Errors.processDescription && (
                          <span className="field-error-text"><AlertTriangle size={13} /> {step3Errors.processDescription}</span>
                        )}
                      </div>

                      <div className="form-group">
                        <label htmlFor="currentBehavior">
                          2. Comportamiento Actual (¿Qué hace o muestra el sistema ahora?) *
                        </label>
                        <div className="quick-templates">
                          <span className="template-label">Sugerencias rápidas:</span>
                          <button
                            type="button"
                            className="template-chip"
                            onClick={() => handleInsertTemplate('currentBehavior', 'El sistema muestra un mensaje de error en pantalla al hacer clic en guardar.')}
                          >
                            + Mensaje de error al guardar
                          </button>
                          <button
                            type="button"
                            className="template-chip"
                            onClick={() => handleInsertTemplate('currentBehavior', 'La pantalla se queda cargando indefinidamente.')}
                          >
                            + Carga indefinida
                          </button>
                        </div>
                        <textarea
                          id="currentBehavior"
                          name="currentBehavior"
                          value={form.currentBehavior}
                          onChange={handleChange}
                          onBlur={handleBlur}
                          rows={3}
                          placeholder='Ej: "Al presionar el botón Procesar, aparece un mensaje rojo que dice Error 500"...'
                          required
                          aria-required="true"
                          aria-describedby="current-count"
                          className={(touched.currentBehavior || attemptedNext[3]) && step3Errors.currentBehavior ? 'input-error' : undefined}
                        />
                        <div className="textarea-footer">
                          <span id="current-count" className={`char-count ${form.currentBehavior.length >= 10 ? 'is-valid-count' : ''}`}>
                            {form.currentBehavior.length} / 10 caracteres mín.
                          </span>
                        </div>
                        {(touched.currentBehavior || attemptedNext[3]) && step3Errors.currentBehavior && (
                          <span className="field-error-text"><AlertTriangle size={13} /> {step3Errors.currentBehavior}</span>
                        )}
                      </div>

                      <div className="form-group">
                        <label htmlFor="expectedBehavior">
                          3. Comportamiento Esperado (¿Qué debería suceder?) *
                        </label>
                        <textarea
                          id="expectedBehavior"
                          name="expectedBehavior"
                          value={form.expectedBehavior}
                          onChange={handleChange}
                          onBlur={handleBlur}
                          rows={3}
                          placeholder='Ej: "Debería emitir el comprobante PDF con la firma y actualizar el saldo actual"...'
                          required
                          aria-required="true"
                          aria-describedby="expected-count"
                          className={(touched.expectedBehavior || attemptedNext[3]) && step3Errors.expectedBehavior ? 'input-error' : undefined}
                        />
                        <div className="textarea-footer">
                          <span id="expected-count" className={`char-count ${form.expectedBehavior.length >= 10 ? 'is-valid-count' : ''}`}>
                            {form.expectedBehavior.length} / 10 caracteres mín.
                          </span>
                        </div>
                        {(touched.expectedBehavior || attemptedNext[3]) && step3Errors.expectedBehavior && (
                          <span className="field-error-text"><AlertTriangle size={13} /> {step3Errors.expectedBehavior}</span>
                        )}
                      </div>
                    </>
                  )}

                  {/* Zona de Evidencias (Adjuntos) */}
                  {!isEditing && (
                    <div className="evidencias-container">
                      <div className="evidencias-header">
                        <h3>Adjuntar Evidencias (Opcional pero recomendado)</h3>
                        <span className="evidencias-subtitle">Máximo 5 capturas y 5 documentos de soporte (hasta 50 MB por archivo)</span>
                      </div>

                      <div className="upload-paste-tip">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink: 0}}><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                        <span><strong>Tip rápido:</strong> Podés pegar capturas directamente con <kbd>Ctrl</kbd> + <kbd>V</kbd> (o <kbd>⌘</kbd> + <kbd>V</kbd>) en esta pantalla.</span>
                      </div>

                      {uploadNotice && (
                        <div className={`upload-notice upload-notice-${uploadNotice.type}`} role="alert">
                          <span className="upload-notice-icon">
                            {uploadNotice.type === 'success' ? (
                              <CheckCircle2 size={18} color="#10b981" />
                            ) : uploadNotice.type === 'warning' ? (
                              <AlertTriangle size={18} color="#f59e0b" />
                            ) : uploadNotice.type === 'info' ? (
                              <Info size={18} color="#3b82f6" />
                            ) : (
                              <XCircle size={18} color="#ef4444" />
                            )}
                          </span>
                          <span className="upload-notice-text">{uploadNotice.message}</span>
                          <button
                            type="button"
                            className="upload-notice-close"
                            onClick={() => setUploadNotice(null)}
                            aria-label="Cerrar notificación"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      )}

                      <div className="form-row">
                        {/* Dropzone Imagenes */}
                        <div className="form-group">
                          <div className="label-with-badge">
                            <label id="screenshot-label">Capturas de Pantalla (JPG, PNG, WebP)</label>
                            <span className={`upload-count-badge ${screenshots.length >= MAX_SCREENSHOTS ? 'is-max' : ''}`}>
                              {screenshots.length} / {MAX_SCREENSHOTS}
                            </span>
                          </div>
                          <div
                            className={`dropzone ${isDragOverScreenshot ? 'is-dragover' : ''} ${screenshots.length >= MAX_SCREENSHOTS ? 'is-disabled' : ''}`}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setIsDragOverScreenshot(true);
                            }}
                            onDragLeave={() => setIsDragOverScreenshot(false)}
                            onDrop={handleScreenshotDrop}
                          >
                            <span className="dropzone-icon"><Image size={36} strokeWidth={1.5} /></span>
                            <p className="dropzone-text">
                              Arrastrá imágenes aquí o{' '}
                              <label htmlFor="screenshot-input" className="dropzone-browse">
                                explorá tus archivos
                              </label>
                            </p>
                            <input
                              id="screenshot-input"
                              type="file"
                              accept="image/jpeg,image/png,image/gif,image/webp"
                              multiple
                              disabled={screenshots.length >= MAX_SCREENSHOTS}
                              onChange={handleScreenshotChange}
                              className="sr-only-input"
                            />
                          </div>

                          {convertingCount > 0 && (
                            <span className="file-hint converting-hint" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                              <Zap size={14} /> Optimizando imágenes a WebP...
                            </span>
                          )}

                          {screenshots.length > 0 && (
                            <div className="screenshot-grid">
                              {screenshots.map((item, idx) => (
                                <div
                                  key={idx}
                                  className="screenshot-tile"
                                  onClick={() => setImagePreviewModal(item)}
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                       e.stopPropagation();
                                       removeScreenshot(idx);
                                    }}
                                    className="screenshot-remove-btn"
                                    aria-label={`Eliminar imagen ${item.name}`}
                                  >
                                    <X size={14} />
                                  </button>
                                  <img
                                    src={item.previewUrl}
                                    alt={item.name}
                                    className="screenshot-thumb"
                                  />
                                  <div className="screenshot-meta">
                                    <div className="screenshot-name">{item.name}</div>
                                    <div className="screenshot-size">{item.size}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Dropzone Documentos */}
                        <div className="form-group">
                          <div className="label-with-badge">
                            <label id="document-label">Documentos de Soporte (PDF, Excel, CSV)</label>
                            <span className={`upload-count-badge ${documents.length >= MAX_DOCUMENTS ? 'is-max' : ''}`}>
                              {documents.length} / {MAX_DOCUMENTS}
                            </span>
                          </div>
                          <div
                            className={`dropzone ${isDragOverDocument ? 'is-dragover' : ''} ${documents.length >= MAX_DOCUMENTS ? 'is-disabled' : ''}`}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setIsDragOverDocument(true);
                            }}
                            onDragLeave={() => setIsDragOverDocument(false)}
                            onDrop={handleDocumentDrop}
                          >
                            <span className="dropzone-icon"><FileText size={36} strokeWidth={1.5} /></span>
                            <p className="dropzone-text">
                              Arrastrá documentos PDF o planillas o{' '}
                              <label htmlFor="document-input" className="dropzone-browse">
                                seleccioná un archivo
                              </label>
                            </p>
                            <input
                              id="document-input"
                              type="file"
                              accept=".pdf,.csv,.xlsx,.xls,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                              multiple
                              disabled={documents.length >= MAX_DOCUMENTS}
                              onChange={handleDocumentChange}
                              className="sr-only-input"
                            />
                          </div>

                          {documents.length > 0 && (
                            <div className="document-list">
                              {documents.map((item, idx) => (
                                <div key={idx} className="document-item">
                                  <div className="document-info">
                                    <span className="document-icon">
                                      {item.type === 'application/pdf' || item.name.endsWith('.pdf') ? <FileText size={18} /> : <FileSpreadsheet size={18} />}
                                    </span>
                                    <div className="document-text">
                                      <div className="document-name">{item.name}</div>
                                      <div className="document-size">{item.size}</div>
                                    </div>
                                  </div>

                                  <div className="document-actions">
                                    {(item.type === 'application/pdf' || item.name.endsWith('.pdf')) && (
                                      <button
                                        type="button"
                                        className="pdf-view-btn"
                                        onClick={() => setPdfPreviewModal(item)}
                                      >
                                        Ver PDF
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      className="document-remove-btn"
                                      onClick={() => removeDocument(idx)}
                                      aria-label={`Eliminar documento ${item.name}`}
                                    >
                                      <X size={14} />
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Acciones Finales del Formulario */}
                  <div className="form-actions-step">
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={handlePrevStep}
                    >
                      ← Volver a Clasificación
                    </button>

                    <button
                      type="submit"
                      className="btn btn-primary btn-submit-lg"
                      style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}
                      disabled={submitting || convertingCount > 0}
                    >
                      {submitting ? (
                        <><Loader2 size={16} className="spin-icon" /> Guardando Solicitud...</>
                      ) : (
                        <><Send size={16} /> Enviar Solicitud Ahora</>
                      )}
                    </button>
                  </div>
                </section>
              )}
            </form>
          </>
        )}
      </div>

      {/* Modales de Vista Previa */}
      {imagePreviewModal && (
        <ImagePreviewModal
          src={imagePreviewModal.previewUrl}
          alt={imagePreviewModal.name}
          onClose={() => setImagePreviewModal(null)}
        />
      )}

      {pdfPreviewModal && (
        <PdfPreviewModal
          url={pdfPreviewModal.previewUrl}
          name={pdfPreviewModal.name}
          onClose={() => setPdfPreviewModal(null)}
        />
      )}
    </div>
  );
}