const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const { formatDateTimeInTimeZone } = require('../utils/reportDateRange.util');

const PAGE_WIDTH = 612; // LETTER width in pt
const PAGE_HEIGHT = 792; // LETTER height in pt
const MARGIN_LEFT = 40;
const MARGIN_RIGHT = 40;
const MARGIN_TOP = 40;
const MARGIN_BOTTOM = 50;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_LEFT - MARGIN_RIGHT; // 532 pt
const CONTENT_BOTTOM_Y = PAGE_HEIGHT - MARGIN_BOTTOM - 16; // 726 pt
const MAX_TABLE_CELL_CHARS = 180;

const COLORS = {
  navy: '#1E3A5F',
  navyLight: '#E9EEF4',
  ink: '#0F172A',
  muted: '#475569',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  zebra: '#F8FAFC',
  white: '#FFFFFF',
  blue: '#1D4ED8',
  green: '#15803D',
  amber: '#B45309',
  red: '#B91C1C',
  totalBg: '#EEF2F6',
  unassignedBg: '#FEF9C3',
};

const ROLE_LABELS = {
  super_admin: 'Super Administrador',
  admin: 'Administrador',
  director: 'Dirección de Sistemas',
  sub_director: 'Subdirección de Sistemas',
  jefe_area: 'Jefatura de Área',
  jefe_st: 'Jefatura de Servicio Técnico',
  developer: 'Desarrollador',
  tecnico: 'Técnico',
  recepcion: 'Recepción',
  requester: 'Solicitante',
};

const STATUS_LABELS = {
  PENDIENTE: 'Pendiente',
  ASIGNADA: 'Asignada',
  EN_PROCESO: 'En Proceso',
  EN_PRUEBAS: 'En Pruebas',
  COMPLETADA: 'Completada',
  RECHAZADA: 'Rechazada',
};

function getRoleLabel(role) {
  return ROLE_LABELS[role] || role || 'Equipo de Sistemas';
}

function getStatusLabel(status) {
  return STATUS_LABELS[status] || status || '—';
}

function findOptionalLogoPath() {
  const candidates = [
    path.resolve(__dirname, '../../assets/logo.png'),
    path.resolve(__dirname, '../../assets/logo.jpg'),
    path.resolve(__dirname, '../../../public/logo.png'),
    path.resolve(__dirname, '../../../public/logo.jpg'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function pdfToBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

function createBaseDocument(title, author) {
  return new PDFDocument({
    size: 'LETTER',
    margins: {
      top: MARGIN_TOP,
      bottom: MARGIN_BOTTOM,
      left: MARGIN_LEFT,
      right: MARGIN_RIGHT,
    },
    bufferPages: true,
    info: {
      Title: title,
      Author: author || 'Departamento de Sistemas',
      Creator: 'Sistema de Gestión de Solicitudes',
    },
  });
}

function ensureSpace(doc, requiredHeight, onNewPage) {
  if (doc.y + requiredHeight > CONTENT_BOTTOM_Y) {
    doc.addPage();
    doc.y = MARGIN_TOP;
    if (typeof onNewPage === 'function') {
      onNewPage();
    }
  }
}

function buildFilterSummary(appliedFilters = {}) {
  const parts = [];
  if (appliedFilters.requestTypeName) {
    parts.push(`Ámbito: ${appliedFilters.requestTypeName}`);
  }
  if (appliedFilters.areaName) {
    parts.push(`Área: ${appliedFilters.areaName}`);
  } else if (appliedFilters.areaId) {
    parts.push(`Área #${appliedFilters.areaId}`);
  }
  if (appliedFilters.systemName) {
    parts.push(`Sistema: ${appliedFilters.systemName}`);
  } else if (appliedFilters.systemId) {
    parts.push(`Sistema #${appliedFilters.systemId}`);
  } else if (appliedFilters.moduleName) {
    parts.push(`Módulo: ${appliedFilters.moduleName}`);
  } else if (appliedFilters.moduleId) {
    parts.push(`Módulo #${appliedFilters.moduleId}`);
  }
  return parts.length > 0 ? parts.join('  |  ') : 'Oficina completa (todas las áreas y sistemas)';
}

function drawInstitutionalHeader(doc, { reportTitle, meta = {}, generatedBy = {}, showFilters = true }) {
  const startY = MARGIN_TOP;
  const headerH = 74;
  const logoPath = findOptionalLogoPath();

  doc.save();
  // Outer institutional banner
  doc.rect(MARGIN_LEFT, startY, CONTENT_WIDTH, headerH).fill(COLORS.navy);

  let textX = MARGIN_LEFT + 14;
  if (logoPath) {
    try {
      doc.image(logoPath, MARGIN_LEFT + 12, startY + 11, { fit: [48, 48] });
      textX = MARGIN_LEFT + 70;
    } catch (err) {
      // Fallback gracefully if image cannot be decoded
    }
  } else {
    doc.rect(MARGIN_LEFT, startY, 6, headerH).fill('#60A5FA');
    textX = MARGIN_LEFT + 16;
  }

  // Left: institutional name & report title
  const leftW = 320;
  doc.fillColor('#CBD5E1')
    .font('Helvetica-Bold')
    .fontSize(8)
    .text('GOBERNACIÓN — DEPARTAMENTO DE SISTEMAS', textX, startY + 12, {
      width: leftW,
      lineBreak: false,
    });

  doc.fillColor(COLORS.white)
    .font('Helvetica-Bold')
    .fontSize(14)
    .text(reportTitle, textX, startY + 25, {
      width: leftW,
      ellipsis: true,
      lineBreak: false,
    });

  doc.fillColor('#E2E8F0')
    .font('Helvetica')
    .fontSize(9)
    .text(`Período: ${meta.periodLabel || '—'}`, textX, startY + 47, {
      width: leftW,
      ellipsis: true,
      lineBreak: false,
    });

  // Right: emission timestamp & issuer
  const rightX = MARGIN_LEFT + CONTENT_WIDTH - 185;
  const rightW = 173;
  const emittedAt = formatDateTimeInTimeZone(new Date(), meta.timeZone || 'America/Caracas');
  const issuerName = generatedBy.fullName || generatedBy.email || 'Usuario Autorizado';
  const issuerRole = generatedBy.position || getRoleLabel(generatedBy.role);

  doc.fillColor('#CBD5E1')
    .font('Helvetica')
    .fontSize(7.5)
    .text(`Emitido: ${emittedAt}`, rightX, startY + 14, {
      width: rightW,
      align: 'right',
      lineBreak: false,
    });

  doc.fillColor(COLORS.white)
    .font('Helvetica-Bold')
    .fontSize(8)
    .text(issuerName, rightX, startY + 28, {
      width: rightW,
      align: 'right',
      ellipsis: true,
      lineBreak: false,
    });

  doc.fillColor('#CBD5E1')
    .font('Helvetica')
    .fontSize(7.5)
    .text(issuerRole, rightX, startY + 41, {
      width: rightW,
      align: 'right',
      ellipsis: true,
      lineBreak: false,
    });

  doc.restore();

  let cursorY = startY + headerH;

  if (showFilters) {
    const filterH = 20;
    const filterText = buildFilterSummary(meta.appliedFilters);
    doc.save();
    doc.rect(MARGIN_LEFT, cursorY, CONTENT_WIDTH, filterH).fill(COLORS.navyLight);
    doc.rect(MARGIN_LEFT, cursorY, CONTENT_WIDTH, filterH)
      .lineWidth(0.5)
      .strokeColor(COLORS.border)
      .stroke();
    doc.fillColor(COLORS.ink)
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text('Alcance / Filtros:', MARGIN_LEFT + 8, cursorY + 6, { width: 78, lineBreak: false });
    doc.fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(7.5)
      .text(filterText, MARGIN_LEFT + 86, cursorY + 6, {
        width: CONTENT_WIDTH - 94,
        ellipsis: true,
        lineBreak: false,
      });
    doc.restore();
    cursorY += filterH;
  }

  doc.y = cursorY + 14;
}

function formatTableCellValue(value) {
  if (value === undefined || value === null) {
    return '—';
  }
  const str = String(value);
  if (str.length <= MAX_TABLE_CELL_CHARS) {
    return str;
  }
  return `${str.slice(0, MAX_TABLE_CELL_CHARS - 1).trimEnd()}…`;
}

function drawSectionTitle(doc, title) {
  ensureSpace(doc, 72);
  const y = doc.y;
  doc.save();
  doc.rect(MARGIN_LEFT, y, 4, 14).fill(COLORS.navy);
  doc.fillColor(COLORS.navy)
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .text(title, MARGIN_LEFT + 10, y + 1.5, {
      width: CONTENT_WIDTH - 10,
      lineBreak: false,
    });
  doc.moveTo(MARGIN_LEFT, y + 18)
    .lineTo(MARGIN_LEFT + CONTENT_WIDTH, y + 18)
    .lineWidth(0.6)
    .strokeColor(COLORS.border)
    .stroke();
  doc.restore();
  doc.y = y + 24;
}

function drawSubSectionTitle(doc, subtitle) {
  ensureSpace(doc, 48);
  const y = doc.y;
  doc.save();
  doc.fillColor(COLORS.ink)
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .text(subtitle, MARGIN_LEFT, y, {
      width: CONTENT_WIDTH,
      lineBreak: false,
    });
  doc.restore();
  doc.y = y + 14;
}

function cleanInlineText(value, maxLen = 110) {
  if (!value) return '';
  const normalized = String(value).replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

function formatDetailSystemArea(item = {}) {
  const sysPart = item.systemName
    ? (item.moduleName && item.moduleName !== item.systemName
      ? `${item.systemName} (${item.moduleName})`
      : item.systemName)
    : (item.moduleName || 'Sin sistema');
  const areaPart = item.areaName || 'Sin área';
  return `${sysPart} / ${areaPart}`;
}

function formatRequestAndResolution(item = {}) {
  const desc = cleanInlineText(item.description, 88);
  const sol = cleanInlineText(item.resolutionNote, 82);
  if (desc && sol) {
    return `${desc}\nSolución: ${sol}`;
  }
  if (sol) {
    return `Solución: ${sol}`;
  }
  return desc || 'Sin detalle registrado';
}

function drawKpiCards(doc, kpis = {}, pendingByStatus = {}, customLabels = {}) {
  ensureSpace(doc, 88);
  const y = doc.y;
  const gap = 10;
  const cardW = (CONTENT_WIDTH - gap * 3) / 4;
  const cardH = 54;

  const cards = [
    {
      label: customLabels.received || 'Recibidas',
      value: kpis.received ?? 0,
      accent: COLORS.blue,
    },
    {
      label: customLabels.completed || 'Atendidas',
      value: kpis.completed ?? 0,
      accent: COLORS.green,
    },
    {
      label: customLabels.pending || 'Pendientes por finalizar',
      value: kpis.pending ?? 0,
      accent: COLORS.amber,
    },
    {
      label: customLabels.rejected || 'Rechazadas',
      value: kpis.rejected ?? 0,
      accent: COLORS.red,
    },
  ];

  doc.save();
  cards.forEach((card, idx) => {
    const x = MARGIN_LEFT + idx * (cardW + gap);
    doc.rect(x, y, cardW, cardH).fill(COLORS.white);
    doc.rect(x, y, cardW, cardH).lineWidth(0.75).strokeColor(COLORS.border).stroke();
    doc.rect(x, y, cardW, 3.5).fill(card.accent);

    doc.fillColor(card.accent)
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(String(card.value), x + 8, y + 11, {
        width: cardW - 16,
        align: 'center',
        lineBreak: false,
      });

    doc.fillColor(COLORS.muted)
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(card.label, x + 6, y + 36, {
        width: cardW - 12,
        align: 'center',
        ellipsis: true,
        lineBreak: false,
      });
  });

  // Pending breakdown + resolution rate bar
  const stripY = y + cardH + 6;
  const stripH = 22;
  doc.rect(MARGIN_LEFT, stripY, CONTENT_WIDTH, stripH).fill(COLORS.zebra);
  doc.rect(MARGIN_LEFT, stripY, CONTENT_WIDTH, stripH)
    .lineWidth(0.6)
    .strokeColor(COLORS.borderLight)
    .stroke();

  const pendingLine = [
    `Pendiente: ${pendingByStatus.PENDIENTE ?? 0}`,
    `Asignada: ${pendingByStatus.ASIGNADA ?? 0}`,
    `En Proceso: ${pendingByStatus.EN_PROCESO ?? 0}`,
    `En Pruebas: ${pendingByStatus.EN_PRUEBAS ?? 0}`,
  ].join('   |   ');

  doc.fillColor(COLORS.ink)
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .text('Desglose de pendientes:', MARGIN_LEFT + 8, stripY + 7, { width: 104, lineBreak: false });

  doc.fillColor(COLORS.muted)
    .font('Helvetica')
    .fontSize(7.5)
    .text(pendingLine, MARGIN_LEFT + 112, stripY + 7, { width: 295, ellipsis: true, lineBreak: false });

  doc.fillColor(COLORS.navy)
    .font('Helvetica-Bold')
    .fontSize(8)
    .text(`Tasa de resolución: ${kpis.resolutionRate ?? 0}%`, MARGIN_LEFT + 408, stripY + 6.5, {
      width: 116,
      align: 'right',
      lineBreak: false,
    });

  doc.restore();
  doc.y = stripY + stripH + 14;
}

function drawEmptyNotice(doc, message = 'No se registraron solicitudes en este período.') {
  ensureSpace(doc, 32);
  const y = doc.y;
  const boxH = 26;
  doc.save();
  doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, boxH).fill(COLORS.zebra);
  doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, boxH)
    .lineWidth(0.6)
    .strokeColor(COLORS.border)
    .stroke();
  doc.fillColor(COLORS.muted)
    .font('Helvetica-Oblique')
    .fontSize(8.5)
    .text(message, MARGIN_LEFT + 10, y + 8, {
      width: CONTENT_WIDTH - 20,
      align: 'center',
      lineBreak: false,
    });
  doc.restore();
  doc.y = y + boxH + 12;
}

function drawTable(doc, { columns, rows = [], totalRow = null, emptyMessage = 'No se registraron solicitudes en este período.' }) {
  if (!rows || rows.length === 0) {
    drawEmptyNotice(doc, emptyMessage);
    return;
  }

  const headerH = 20;
  const minRowH = 18;
  const padX = 5;
  const padY = 4;

  const drawHeader = () => {
    const y = doc.y;
    doc.save();
    doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, headerH).fill(COLORS.navy);
    let x = MARGIN_LEFT;
    for (const col of columns) {
      doc.fillColor(COLORS.white)
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text(col.label, x + padX, y + 6, {
          width: col.width - padX * 2,
          align: col.align || 'left',
          ellipsis: true,
          lineBreak: false,
        });
      x += col.width;
    }
    doc.restore();
    doc.y = y + headerH;
  };

  ensureSpace(doc, headerH + minRowH);
  drawHeader();

  rows.forEach((row, index) => {
    const fontSize = 7.5;

    let rowH = minRowH;
    for (const col of columns) {
      const val = formatTableCellValue(row[col.key]);
      doc.font(col.bold || row._bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
      const h = doc.heightOfString(val, { width: col.width - padX * 2 });
      rowH = Math.max(rowH, Math.ceil(h) + padY * 2);
    }

    ensureSpace(doc, rowH, drawHeader);
    const y = doc.y;
    const fill = row._highlight
      ? COLORS.unassignedBg
      : (index % 2 === 1 ? COLORS.zebra : COLORS.white);

    doc.save();
    doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, rowH).fill(fill);
    doc.moveTo(MARGIN_LEFT, y + rowH)
      .lineTo(MARGIN_LEFT + CONTENT_WIDTH, y + rowH)
      .lineWidth(0.4)
      .strokeColor(COLORS.borderLight)
      .stroke();

    let x = MARGIN_LEFT;
    for (const col of columns) {
      const val = formatTableCellValue(row[col.key]);
      doc.fillColor(COLORS.ink)
        .font(col.bold || row._bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fontSize)
        .text(val, x + padX, y + padY, {
          width: col.width - padX * 2,
          align: col.align || 'left',
        });
      x += col.width;
    }
    doc.restore();
    doc.y = y + rowH;
  });

  if (totalRow) {
    const totalH = 20;
    ensureSpace(doc, totalH, drawHeader);
    const y = doc.y;
    doc.save();
    doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, totalH).fill(COLORS.totalBg);
    doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, totalH)
      .lineWidth(0.6)
      .strokeColor(COLORS.border)
      .stroke();

    let x = MARGIN_LEFT;
    for (const col of columns) {
      const val = totalRow[col.key] !== undefined && totalRow[col.key] !== null
        ? String(totalRow[col.key])
        : '';
      doc.fillColor(COLORS.navy)
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text(val, x + padX, y + 6, {
          width: col.width - padX * 2,
          align: col.align || 'left',
          lineBreak: false,
        });
      x += col.width;
    }
    doc.restore();
    doc.y = y + totalH;
  }

  doc.y += 12;
}

function drawCollaboratorCard(doc, person = {}, meta = {}) {
  ensureSpace(doc, 68);
  const y = doc.y;
  const cardH = 56;
  const halfW = CONTENT_WIDTH / 2;

  doc.save();
  doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, cardH).fill(COLORS.navyLight);
  doc.rect(MARGIN_LEFT, y, CONTENT_WIDTH, cardH)
    .lineWidth(0.75)
    .strokeColor(COLORS.border)
    .stroke();

  const drawField = (x, rowY, label, value, width) => {
    doc.fillColor(COLORS.muted)
      .font('Helvetica-Bold')
      .fontSize(7)
      .text(label, x, rowY, { width: 58, lineBreak: false });
    doc.fillColor(COLORS.ink)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(value || '—', x + 58, rowY - 0.5, {
        width: width - 64,
        ellipsis: true,
        lineBreak: false,
      });
  };

  drawField(MARGIN_LEFT + 10, y + 10, 'Nombre:', person.fullName || '—', halfW - 12);
  drawField(MARGIN_LEFT + 10, y + 25, 'Cargo:', person.position || 'No especificado', halfW - 12);
  drawField(MARGIN_LEFT + 10, y + 40, 'Rol:', getRoleLabel(person.role), halfW - 12);

  drawField(MARGIN_LEFT + halfW + 8, y + 10, 'Área:', person.areaName || 'Sin área asignada', halfW - 12);
  drawField(MARGIN_LEFT + halfW + 8, y + 25, 'Período:', meta.periodLabel || '—', halfW - 12);
  drawField(
    MARGIN_LEFT + halfW + 8,
    y + 40,
    'Tipo:',
    meta.periodTypeLabel || '—',
    halfW - 12
  );

  doc.restore();
  doc.y = y + cardH + 14;
}

function drawSignatureBlock(doc, {
  leftTitle,
  leftName,
  leftSubtitle,
  rightTitle,
  rightName,
  rightSubtitle,
}) {
  ensureSpace(doc, 92);
  const startY = doc.y + 18;
  const lineW = 210;
  const leftX = MARGIN_LEFT + 18;
  const rightX = MARGIN_LEFT + CONTENT_WIDTH - lineW - 18;

  doc.save();
  // Left signature line
  doc.moveTo(leftX, startY + 26)
    .lineTo(leftX + lineW, startY + 26)
    .lineWidth(0.75)
    .strokeColor(COLORS.ink)
    .stroke();

  doc.fillColor(COLORS.muted)
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .text(leftTitle, leftX, startY + 31, { width: lineW, align: 'center', lineBreak: false });

  if (leftName) {
    doc.fillColor(COLORS.ink)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(leftName, leftX, startY + 42, { width: lineW, align: 'center', ellipsis: true, lineBreak: false });
  }
  if (leftSubtitle) {
    doc.fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(7.5)
      .text(leftSubtitle, leftX, startY + 53, { width: lineW, align: 'center', ellipsis: true, lineBreak: false });
  }

  // Right signature line
  doc.moveTo(rightX, startY + 26)
    .lineTo(rightX + lineW, startY + 26)
    .lineWidth(0.75)
    .strokeColor(COLORS.ink)
    .stroke();

  doc.fillColor(COLORS.muted)
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .text(rightTitle, rightX, startY + 31, { width: lineW, align: 'center', lineBreak: false });

  if (rightName) {
    doc.fillColor(COLORS.ink)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(rightName, rightX, startY + 42, { width: lineW, align: 'center', ellipsis: true, lineBreak: false });
  }
  if (rightSubtitle) {
    doc.fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(7.5)
      .text(rightSubtitle, rightX, startY + 53, { width: lineW, align: 'center', ellipsis: true, lineBreak: false });
  }

  doc.restore();
  doc.y = startY + 70;
}

function stampPageFooters(doc, footerLeftLabel) {
  const range = doc.bufferedPageRange();
  const totalPages = range.count;

  for (let i = range.start; i < range.start + totalPages; i += 1) {
    doc.switchToPage(i);
    const prevBottomMargin = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    const lineY = PAGE_HEIGHT - 36;
    doc.save();
    doc.moveTo(MARGIN_LEFT, lineY)
      .lineTo(MARGIN_LEFT + CONTENT_WIDTH, lineY)
      .lineWidth(0.5)
      .strokeColor(COLORS.border)
      .stroke();

    doc.fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(7.5)
      .text(footerLeftLabel, MARGIN_LEFT, lineY + 6, {
        width: 360,
        ellipsis: true,
        lineBreak: false,
      });

    doc.fillColor(COLORS.muted)
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text(`Página ${i - range.start + 1} de ${totalPages}`, MARGIN_LEFT + 370, lineY + 6, {
        width: CONTENT_WIDTH - 370,
        align: 'right',
        lineBreak: false,
      });

    doc.restore();
    doc.page.margins.bottom = prevBottomMargin;
  }
}

function sumColumn(rows, key) {
  return rows.reduce((acc, item) => acc + (Number(item[key]) || 0), 0);
}

/**
 * Generates the Consolidated Executive Office Report PDF as a Buffer.
 */
async function generateExecutiveReportPdf(summary, generatedBy = {}) {
  const meta = summary?.meta || {};
  const kpis = summary?.kpis || { received: 0, completed: 0, pending: 0, rejected: 0, resolutionRate: 0 };
  const pendingByStatus = summary?.pendingByStatus || {};
  const bySystem = summary?.bySystem || [];
  const byArea = summary?.byArea || [];
  const byPerson = summary?.byPerson || [];
  const detailedCompleted = summary?.detailedRequests?.completed || [];
  const detailedActive = summary?.detailedRequests?.active || [];
  const timeZone = meta.timeZone || 'America/Caracas';

  const periodTypeLabel = meta.periodTypeLabel || 'DIARIO';
  const reportTitle = `REPORTE EJECUTIVO ${periodTypeLabel}`;

  const doc = createBaseDocument(
    `${reportTitle} - ${meta.periodLabel || ''}`,
    generatedBy.fullName || 'Departamento de Sistemas'
  );
  const bufferPromise = pdfToBuffer(doc);

  drawInstitutionalHeader(doc, {
    reportTitle,
    meta,
    generatedBy,
    showFilters: true,
  });

  // Section 1: Resumen General
  drawSectionTitle(doc, '1. RESUMEN GENERAL');
  drawKpiCards(doc, kpis, pendingByStatus);

  const totalActivity = (kpis.received || 0) + (kpis.completed || 0) + (kpis.pending || 0) + (kpis.rejected || 0);
  if (totalActivity === 0) {
    drawEmptyNotice(doc, 'No se registraron solicitudes en este período.');
  }

  // Section 2: Solicitudes por Sistema
  drawSectionTitle(doc, '2. SOLICITUDES POR SISTEMA');
  drawTable(doc, {
    columns: [
      { key: 'name', label: 'Sistema', width: 280, align: 'left' },
      { key: 'received', label: 'Recibidas', width: 63, align: 'right' },
      { key: 'completed', label: 'Atendidas', width: 63, align: 'right' },
      { key: 'pending', label: 'Pendientes', width: 63, align: 'right' },
      { key: 'rejected', label: 'Rechazadas', width: 63, align: 'right' },
    ],
    rows: bySystem.map((item) => ({
      name: item.name,
      received: item.received,
      completed: item.completed,
      pending: item.pending,
      rejected: item.rejected,
      _highlight: item.systemId === null,
    })),
    totalRow: bySystem.length > 0 ? {
      name: 'TOTAL',
      received: sumColumn(bySystem, 'received'),
      completed: sumColumn(bySystem, 'completed'),
      pending: sumColumn(bySystem, 'pending'),
      rejected: sumColumn(bySystem, 'rejected'),
    } : null,
  });

  // Section 3: Solicitudes por Área
  drawSectionTitle(doc, '3. SOLICITUDES POR ÁREA');
  drawTable(doc, {
    columns: [
      { key: 'name', label: 'Área', width: 280, align: 'left' },
      { key: 'received', label: 'Recibidas', width: 63, align: 'right' },
      { key: 'completed', label: 'Atendidas', width: 63, align: 'right' },
      { key: 'pending', label: 'Pendientes', width: 63, align: 'right' },
      { key: 'rejected', label: 'Rechazadas', width: 63, align: 'right' },
    ],
    rows: byArea.map((item) => ({
      name: item.name,
      received: item.received,
      completed: item.completed,
      pending: item.pending,
      rejected: item.rejected,
      _highlight: item.areaId === null,
    })),
    totalRow: byArea.length > 0 ? {
      name: 'TOTAL',
      received: sumColumn(byArea, 'received'),
      completed: sumColumn(byArea, 'completed'),
      pending: sumColumn(byArea, 'pending'),
      rejected: sumColumn(byArea, 'rejected'),
    } : null,
  });

  // Section 4: Rendimiento por Persona
  drawSectionTitle(doc, '4. RENDIMIENTO POR PERSONA');
  drawTable(doc, {
    columns: [
      { key: 'fullName', label: 'Colaborador', width: 172, align: 'left' },
      { key: 'areaName', label: 'Área', width: 116, align: 'left' },
      { key: 'received', label: 'Recibidas', width: 61, align: 'right' },
      { key: 'completed', label: 'Atendidas', width: 61, align: 'right' },
      { key: 'pending', label: 'Pendientes', width: 61, align: 'right' },
      { key: 'rejected', label: 'Rechazadas', width: 61, align: 'right' },
    ],
    rows: byPerson.map((item) => ({
      fullName: item.fullName,
      areaName: item.areaName || (item.userId === null ? '—' : 'Sin área'),
      received: item.received,
      completed: item.completed,
      pending: item.pending,
      rejected: item.rejected,
      _bold: item.userId === null,
      _highlight: item.userId === null,
    })),
    totalRow: byPerson.length > 0 ? {
      fullName: 'TOTAL',
      areaName: `${byPerson.filter((p) => p.userId !== null).length} colaboradores`,
      received: sumColumn(byPerson, 'received'),
      completed: sumColumn(byPerson, 'completed'),
      pending: sumColumn(byPerson, 'pending'),
      rejected: sumColumn(byPerson, 'rejected'),
    } : null,
    emptyMessage: 'No hay colaboradores registrados en el alcance seleccionado.',
  });

  // Section 5: Detalle de Solicitudes del Período
  if (detailedCompleted.length > 0 || detailedActive.length > 0) {
    drawSectionTitle(doc, '5. DETALLE DE SOLICITUDES DEL PERÍODO');

    drawSubSectionTitle(doc, '5.1 Solicitudes Atendidas (Finalizadas) en el Período');
    drawTable(doc, {
      columns: [
        { key: 'ticketCode', label: 'Código', width: 78, align: 'left', bold: true },
        { key: 'systemArea', label: 'Sistema / Área', width: 124, align: 'left' },
        { key: 'assignedTo', label: 'Atendido por', width: 98, align: 'left' },
        { key: 'requestAndSolution', label: 'Solicitud y Solución', width: 168, align: 'left' },
        { key: 'closedAt', label: 'Cierre', width: 64, align: 'center' },
      ],
      rows: detailedCompleted.map((item) => ({
        ticketCode: item.ticketCode || (item.requestId ? `#${item.requestId}` : '—'),
        systemArea: formatDetailSystemArea(item),
        assignedTo: item.assignedToName || 'Sin asignar',
        requestAndSolution: formatRequestAndResolution(item),
        closedAt: item.completedAt ? (formatDateTimeInTimeZone(item.completedAt, timeZone) || '—') : '—',
      })),
      emptyMessage: 'No se finalizaron solicitudes en este período.',
    });

    drawSubSectionTitle(doc, '5.2 Solicitudes Recibidas / En Gestión');
    drawTable(doc, {
      columns: [
        { key: 'ticketCode', label: 'Código', width: 78, align: 'left', bold: true },
        { key: 'systemArea', label: 'Sistema / Área', width: 124, align: 'left' },
        { key: 'assignedTo', label: 'Responsable', width: 98, align: 'left' },
        { key: 'status', label: 'Estado', width: 74, align: 'left' },
        { key: 'detail', label: 'Detalle', width: 158, align: 'left' },
      ],
      rows: detailedActive.map((item) => ({
        ticketCode: item.ticketCode || (item.requestId ? `#${item.requestId}` : '—'),
        systemArea: formatDetailSystemArea(item),
        assignedTo: item.assignedToName || 'Sin asignar',
        status: getStatusLabel(item.status),
        detail: cleanInlineText(item.description, 165) || 'Sin descripción',
      })),
      emptyMessage: 'No hay solicitudes pendientes o en curso en este período.',
    });
  }

  // Signature block
  const issuerName = generatedBy.fullName || generatedBy.email || 'Usuario Autorizado';
  const issuerSubtitle = generatedBy.position || getRoleLabel(generatedBy.role);
  drawSignatureBlock(doc, {
    leftTitle: 'Elaborado por:',
    leftName: issuerName,
    leftSubtitle: issuerSubtitle,
    rightTitle: 'Revisado y Aprobado por:',
    rightName: 'Dirección de Sistemas',
    rightSubtitle: 'Departamento de Sistemas',
  });

  stampPageFooters(doc, `Departamento de Sistemas — ${reportTitle} (${meta.periodLabel || ''})`);
  doc.end();

  return bufferPromise;
}

/**
 * Generates the Individual Collaborator Management Report PDF as a Buffer.
 */
async function generatePersonReportPdf(personReport, generatedBy = {}) {
  const meta = personReport?.meta || {};
  const person = personReport?.person || {};
  const kpis = personReport?.kpis || { received: 0, completed: 0, pending: 0, rejected: 0, resolutionRate: 0 };
  const pendingByStatus = personReport?.pendingByStatus || {};
  const bySystem = personReport?.bySystem || [];
  const byArea = personReport?.byArea || [];
  const requests = personReport?.requests || [];
  const timeZone = meta.timeZone || 'America/Caracas';

  const reportTitle = 'REPORTE INDIVIDUAL DE GESTIÓN';
  const doc = createBaseDocument(
    `${reportTitle} - ${person.fullName || ''} - ${meta.periodLabel || ''}`,
    generatedBy.fullName || 'Departamento de Sistemas'
  );
  const bufferPromise = pdfToBuffer(doc);

  drawInstitutionalHeader(doc, {
    reportTitle,
    meta,
    generatedBy,
    showFilters: Boolean(meta.appliedFilters?.requestTypeName || meta.appliedFilters?.areaName),
  });

  // Collaborator info card
  drawCollaboratorCard(doc, person, meta);

  // KPIs
  drawSectionTitle(doc, '1. RESUMEN DE GESTIÓN');
  drawKpiCards(doc, kpis, pendingByStatus, {
    received: 'Asignadas / Recibidas',
    completed: 'Atendidas (Finalizadas)',
    pending: 'Pendientes por finalizar',
    rejected: 'Rechazadas',
  });

  // Compact Breakdown by System and Area
  if (bySystem.length > 0 || byArea.length > 0) {
    drawSectionTitle(doc, '2. DESGLOSE POR SISTEMA Y ÁREA');

    if (bySystem.length > 0) {
      drawTable(doc, {
        columns: [
          { key: 'name', label: 'Sistema', width: 280, align: 'left' },
          { key: 'received', label: 'Recibidas', width: 63, align: 'right' },
          { key: 'completed', label: 'Atendidas', width: 63, align: 'right' },
          { key: 'pending', label: 'Pendientes', width: 63, align: 'right' },
          { key: 'rejected', label: 'Rechazadas', width: 63, align: 'right' },
        ],
        rows: bySystem.map((item) => ({
          name: item.name,
          received: item.received,
          completed: item.completed,
          pending: item.pending,
          rejected: item.rejected,
        })),
      });
    }

    if (byArea.length > 0) {
      drawTable(doc, {
        columns: [
          { key: 'name', label: 'Área', width: 280, align: 'left' },
          { key: 'received', label: 'Recibidas', width: 63, align: 'right' },
          { key: 'completed', label: 'Atendidas', width: 63, align: 'right' },
          { key: 'pending', label: 'Pendientes', width: 63, align: 'right' },
          { key: 'rejected', label: 'Rechazadas', width: 63, align: 'right' },
        ],
        rows: byArea.map((item) => ({
          name: item.name,
          received: item.received,
          completed: item.completed,
          pending: item.pending,
          rejected: item.rejected,
        })),
      });
    }
  }

  // Detailed requests table
  const detailSectionNum = (bySystem.length > 0 || byArea.length > 0) ? '3' : '2';
  drawSectionTitle(doc, `${detailSectionNum}. DETALLE DE SOLICITUDES`);
  drawTable(doc, {
    columns: [
      { key: 'ticket_code', label: 'Código', width: 86, align: 'left', bold: true },
      { key: 'system_area', label: 'Sistema / Área', width: 170, align: 'left' },
      { key: 'status', label: 'Estado', width: 88, align: 'left' },
      { key: 'created_at', label: 'Creación', width: 94, align: 'center' },
      { key: 'completed_at', label: 'Cierre', width: 94, align: 'center' },
    ],
    rows: requests.map((req) => {
      const sysPart = req.system_name
        ? (req.module_name ? `${req.system_name} (${req.module_name})` : req.system_name)
        : (req.module_name || req.request_type_name || 'Sin sistema');
      const areaPart = req.area_name || 'Sin área';
      return {
        ticket_code: req.ticket_code || `#${req.request_id}`,
        system_area: `${sysPart} / ${areaPart}`,
        status: getStatusLabel(req.status),
        created_at: formatDateTimeInTimeZone(req.created_at, timeZone) || '—',
        completed_at: req.completed_at ? formatDateTimeInTimeZone(req.completed_at, timeZone) : '—',
      };
    }),
    emptyMessage: 'No se registraron solicitudes en este período.',
  });

  // Signature block
  drawSignatureBlock(doc, {
    leftTitle: 'Colaborador',
    leftName: person.fullName || '—',
    leftSubtitle: person.position || getRoleLabel(person.role),
    rightTitle: 'Subdirección / Dirección de Sistemas',
    rightName: 'Departamento de Sistemas',
    rightSubtitle: 'Gobernación',
  });

  stampPageFooters(
    doc,
    `Departamento de Sistemas — Reporte Individual: ${person.fullName || ''} (${meta.periodLabel || ''})`
  );
  doc.end();

  return bufferPromise;
}

module.exports = {
  generateExecutiveReportPdf,
  generatePersonReportPdf,
  getRoleLabel,
  getStatusLabel,
};
