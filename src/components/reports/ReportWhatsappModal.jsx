import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MessageCircle,
  Phone,
  RefreshCw,
  X,
} from 'lucide-react';
import { reportApi } from '../../services/api';

const MAX_RECOMMENDED_CHARS = 3400;

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return;
  }

  const fallbackArea = document.createElement('textarea');
  fallbackArea.value = text;
  fallbackArea.setAttribute('readonly', '');
  fallbackArea.style.position = 'fixed';
  fallbackArea.style.opacity = '0';
  document.body.appendChild(fallbackArea);
  fallbackArea.select();
  document.execCommand('copy');
  document.body.removeChild(fallbackArea);
}

export default function ReportWhatsappModal({
  isOpen,
  onClose,
  period,
  date,
  areaId,
  systemId,
  meta,
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [periodLabel, setPeriodLabel] = useState('');
  const [copied, setCopied] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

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

  useEffect(() => {
    if (!isOpen) return undefined;

    let isActive = true;
    setLoading(true);
    setError(null);
    setCopied(false);

    reportApi
      .getWhatsappSummary({ period, date, areaId, systemId })
      .then((data) => {
        if (!isActive) return;
        setPhone(data?.whatsappPhone || '');
        setText(data?.text || '');
        setPeriodLabel(data?.periodLabel || meta?.periodLabel || '');
      })
      .catch((err) => {
        if (!isActive) return;
        const message =
          err?.response?.data?.error ||
          err?.message ||
          'No se pudo generar el resumen para WhatsApp';
        setError(message);
      })
      .finally(() => {
        if (isActive) setLoading(false);
      });

    return () => {
      isActive = false;
    };
  }, [isOpen, period, date, areaId, systemId, meta?.periodLabel, reloadToken]);

  const handleBackdropClick = (event) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  const handleCopy = useCallback(async () => {
    if (!text.trim()) return;
    try {
      await copyTextToClipboard(text);
      setCopied(true);
      toast.success('Resumen copiado al portapapeles');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.error('No se pudo copiar el texto al portapapeles');
    }
  }, [text]);

  const handleOpenWhatsapp = useCallback(() => {
    const trimmedText = text.trim();
    if (!trimmedText) {
      toast.error('El mensaje de resumen está vacío');
      return;
    }

    const digits = String(phone || '').replace(/\D/g, '');
    const encodedText = encodeURIComponent(trimmedText);
    const targetUrl = digits
      ? `https://wa.me/${digits}?text=${encodedText}`
      : `https://api.whatsapp.com/send?text=${encodedText}`;

    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }, [phone, text]);

  if (!isOpen) return null;

  const charCount = text.length;
  const isOverRecommended = charCount > MAX_RECOMMENDED_CHARS;

  return (
    <div
      className="report-modal-backdrop"
      onClick={handleBackdropClick}
      role="presentation"
    >
      <div
        className="report-modal report-modal--md"
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-whatsapp-modal-title"
      >
        <header className="report-modal-header">
          <div className="report-modal-title-wrap">
            <span className="report-modal-icon report-modal-icon--whatsapp" aria-hidden="true">
              <MessageCircle size={19} />
            </span>
            <div>
              <h2 id="report-whatsapp-modal-title" className="report-modal-title">
                Compartir Resumen por WhatsApp
              </h2>
              <p className="report-modal-subtitle">
                {meta?.periodTypeLabel ? `${meta.periodTypeLabel} · ` : ''}
                {periodLabel || meta?.periodLabel || 'Período activo'}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="report-modal-close"
            onClick={onClose}
            aria-label="Cerrar ventana de WhatsApp"
          >
            <X size={18} />
          </button>
        </header>

        <div className="report-modal-body">
          {loading ? (
            <div className="report-modal-loading" role="status" aria-live="polite">
              <Loader2 size={26} className="spin-icon" />
              <span>Generando resumen ejecutivo...</span>
            </div>
          ) : error ? (
            <div className="report-error-banner" role="alert">
              <div className="report-error-content">
                <AlertCircle size={18} />
                <span>{error}</span>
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
          ) : (
            <>
              <div className="report-form-field">
                <label htmlFor="report-whatsapp-phone" className="report-form-label">
                  Número de WhatsApp (opcional, con código de país ej. 58412...)
                </label>
                <div className="report-input-wrap report-input-wrap--full">
                  <span className="report-input-icon" aria-hidden="true">
                    <Phone size={15} />
                  </span>
                  <input
                    id="report-whatsapp-phone"
                    type="tel"
                    className="report-text-input report-text-input--with-icon"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Ej: 584121234567 (deje vacío para elegir contacto en WhatsApp)"
                  />
                </div>
              </div>

              <div className="report-form-field">
                <div className="report-form-label-row">
                  <label htmlFor="report-whatsapp-text" className="report-form-label">
                    Mensaje de resumen ejecutivo (editable)
                  </label>
                  <span
                    className={`report-char-counter ${isOverRecommended ? 'is-warning' : ''}`}
                  >
                    {charCount.toLocaleString('es-VE')} / {MAX_RECOMMENDED_CHARS} caracteres
                  </span>
                </div>
                <textarea
                  id="report-whatsapp-text"
                  className="report-textarea"
                  rows={12}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </div>
            </>
          )}
        </div>

        <footer className="report-modal-footer">
          <button
            type="button"
            className="report-btn-ghost"
            onClick={onClose}
          >
            Cerrar
          </button>

          <div className="report-modal-footer-actions">
            <button
              type="button"
              className="report-btn-secondary"
              onClick={handleCopy}
              disabled={loading || Boolean(error) || !text.trim()}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />}
              <span>{copied ? 'Copiado' : 'Copiar texto'}</span>
            </button>

            <button
              type="button"
              className="report-pdf-cta"
              onClick={handleOpenWhatsapp}
              disabled={loading || Boolean(error) || !text.trim()}
            >
              <MessageCircle size={16} />
              <span>Abrir en WhatsApp</span>
              <ExternalLink size={14} />
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
