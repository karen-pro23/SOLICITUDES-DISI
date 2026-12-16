const fs = require('fs');
const requestService = require('../services/request.service');
const fileService = require('../services/file.service');
const commentService = require('../services/comment.service');
const clickupService = require('../services/clickup.service');
const pool = require('../db/pool');

function extractUploadedFiles(reqFiles) {
  if (!reqFiles) return [];
  if (Array.isArray(reqFiles)) return reqFiles.filter(Boolean);
  if (typeof reqFiles !== 'object') return [];

  const files = [];
  for (const [fieldName, list] of Object.entries(reqFiles)) {
    if (!Array.isArray(list)) continue;
    for (const file of list) {
      if (!file) continue;
      files.push(file.fieldname ? file : { ...file, fieldname: fieldName });
    }
  }
  return files;
}

function cleanupUploadedFiles(files) {
  for (const file of files) {
    if (file && file.path) {
      fs.unlink(file.path, () => {});
    }
  }
}

async function getIntakeOptions(req, res, next) {
  try {
    const options = await requestService.getIntakeOptions();
    res.json(options);
  } catch (err) { next(err); }
}

async function getAll(req, res, next) {
  try {
    const result = await requestService.findAll(
      req.query,
      req.user.userId,
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.is_jefe_departamento,
      req.user.areaId
    );
    res.json(result);
  } catch (err) { next(err); }
}

async function getById(req, res, next) {
  try {
    const request = await requestService.findById(
      parseInt(req.params.id, 10),
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.userId,
      req.user.is_jefe_departamento,
      req.user.areaId
    );
    if (!request) return res.status(404).json({ error: 'Solicitud no encontrada' });

    const [attachments, history, comments] = await Promise.all([
      requestService.getAttachments(request.request_id),
      requestService.getHistory(request.request_id),
      commentService.getByRequest(request.request_id, req.user.role),
    ]);

    res.json({ request, attachments, history, comments });
  } catch (err) { next(err); }
}

async function create(req, res, next) {
  const uploadedFiles = extractUploadedFiles(req.files);
  let requestCreated = false;

  try {
    const body = req.body || {};
    const isExplicitInternal = String(body.mode || '').trim().toLowerCase() === 'internal';
    const areaIdRaw = body.areaId !== undefined && body.areaId !== null ? String(body.areaId).trim() : '';
    const hasAreaIdInput = Boolean(areaIdRaw) && areaIdRaw.toLowerCase() !== 'null' && areaIdRaw.toLowerCase() !== 'undefined';
    const isAuthorizedInternalRole = requestService.INTERNAL_INTAKE_ROLES.includes(req.user?.role);

    if (isExplicitInternal && !isAuthorizedInternalRole) {
      cleanupUploadedFiles(uploadedFiles);
      return res.status(403).json({ error: 'No tienes permiso para registrar solicitudes en modo interno' });
    }

    const isInternalMode = isExplicitInternal || (hasAreaIdInput && isAuthorizedInternalRole);
    let request;

    if (isInternalMode) {
      request = await requestService.createInternal(body, req.user);
    } else {
      const requestTypeId = parseInt(body.requestTypeId, 10);
      const isServiceTech = requestTypeId === 8;
      const cleanEquipment = typeof body.equipment === 'string'
        ? body.equipment.trim().slice(0, 200)
        : '';
      const cleanProcessDescription = typeof body.processDescription === 'string'
        ? body.processDescription.trim()
        : '';
      const cleanCurrentBehavior = typeof body.currentBehavior === 'string'
        ? body.currentBehavior.trim()
        : '';
      const cleanExpectedBehavior = typeof body.expectedBehavior === 'string'
        ? body.expectedBehavior.trim()
        : '';

      if (isServiceTech) {
        if (!cleanEquipment) {
          cleanupUploadedFiles(uploadedFiles);
          return res.status(400).json({ error: 'Debe indicar el equipo que necesita reparación' });
        }
        if (cleanProcessDescription.length < 10) {
          cleanupUploadedFiles(uploadedFiles);
          return res.status(400).json({ error: 'La descripción del problema debe tener al menos 10 caracteres' });
        }
      } else {
        if (!cleanProcessDescription || !cleanCurrentBehavior || !cleanExpectedBehavior) {
          cleanupUploadedFiles(uploadedFiles);
          return res.status(400).json({ error: 'Todos los campos de contexto son obligatorios' });
        }
      }

      const data = {
        moduleId: isServiceTech ? null : parseInt(body.moduleId, 10),
        systemId: isServiceTech ? null : (body.systemId ? parseInt(body.systemId, 10) : null),
        requestTypeId,
        priority: body.priority,
        processDescription: cleanProcessDescription,
        currentBehavior: cleanCurrentBehavior,
        expectedBehavior: cleanExpectedBehavior,
        extension: body.extension,
        equipment: isServiceTech ? (cleanEquipment || null) : null,
      };

      request = await requestService.create(data, req.user.userId, req.user.departmentId);
    }

    requestCreated = true;

    // Procesar archivos si vienen (soporta objeto de upload.fields y fallback Array)
    const attachments = [];
    for (const file of uploadedFiles) {
      const fileType = file.fieldname === 'screenshots' ? 'screenshot' : 'document';
      try {
        const attachment = await fileService.saveAttachment(request.request_id, file, fileType);
        attachments.push(attachment);
      } catch (err) {
        console.error('Error saving attachment:', err.message);
      }
    }

    // Crear tarea en ClickUp (asíncrono, no bloquea la respuesta)
    Promise.resolve(clickupService.createTaskFromRequest(request, request.ticket_code))
      .then(task => {
        if (task) {
          // Guardar el task_id de ClickUp en la solicitud
          pool.query(
            'UPDATE requests SET clickup_task_id = $1 WHERE request_id = $2',
            [task.id, request.request_id]
          ).catch(err => console.error('Error saving ClickUp task_id:', err.message));
        }
      })
      .catch(err => console.error('Error creating ClickUp task:', err.message));

    res.status(201).json({ request, attachments });
  } catch (err) {
    if (!requestCreated) {
      cleanupUploadedFiles(uploadedFiles);
    }
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

async function updateStatus(req, res, next) {
  try {
    const { status, rejectionReason, assetConsecutive, observation, closeObservations } = req.body;
    if (!status) return res.status(400).json({ error: 'Estado requerido' });

    const finalObs = observation || closeObservations || null;
    const request = await requestService.updateStatus(
      parseInt(req.params.id, 10),
      status,
      rejectionReason,
      req.user.userId,
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.is_jefe_departamento,
      assetConsecutive,
      finalObs
    );
    res.json({ request });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

async function updatePriority(req, res, next) {
  try {
    const { priority } = req.body;
    if (!priority) return res.status(400).json({ error: 'Prioridad requerida' });

    const request = await requestService.updatePriority(
      parseInt(req.params.id, 10),
      priority,
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.userId,
      req.user.is_jefe_departamento
    );
    res.json({ request });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

async function assign(req, res, next) {
  try {
    const { assigneeId, assignedDepartmentId, areaId, assetConsecutive } = req.body;
    if (!assigneeId && !assignedDepartmentId && !areaId) return res.status(400).json({ error: 'Debe especificar el empleado, el departamento o el área para asignar' });

    const request = await requestService.assign(
      parseInt(req.params.id, 10),
      assigneeId ? parseInt(assigneeId, 10) : null,
      assignedDepartmentId ? parseInt(assignedDepartmentId, 10) : null,
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.userId,
      req.user.is_jefe_departamento,
      areaId ? parseInt(areaId, 10) : null,
      req.user.areaId,
      assetConsecutive
    );
    res.json({ request });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

async function getAttachmentDownload(req, res, next) {
  try {
    const attachment = await fileService.getAttachment(parseInt(req.params.fileId, 10));
    if (!attachment) return res.status(404).json({ error: 'Archivo no encontrado' });

    // Verificar acceso a la solicitud
    const request = await requestService.findById(
      attachment.request_id,
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.userId,
      req.user.is_jefe_departamento
    );
    if (!request) return res.status(404).json({ error: 'Solicitud no encontrada' });

    res.download(attachment.file_path, attachment.file_name, {
      headers: {
        'Content-Disposition': `attachment; filename="${attachment.file_name}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) { next(err); }
}

async function getAttachmentPreview(req, res, next) {
  try {
    const attachment = await fileService.getAttachment(parseInt(req.params.fileId, 10));
    if (!attachment) return res.status(404).json({ error: 'Archivo no encontrado' });

    // Verificar acceso a la solicitud
    const request = await requestService.findById(
      attachment.request_id,
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.userId,
      req.user.is_jefe_departamento
    );
    if (!request) return res.status(404).json({ error: 'Solicitud no encontrada' });

    const fs = require('fs');
    if (!fs.existsSync(attachment.file_path)) {
      return res.status(404).json({ error: 'Archivo no encontrado en disco' });
    }

    res.setHeader('Content-Type', attachment.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${attachment.file_name}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const fileStream = fs.createReadStream(attachment.file_path);
    fileStream.pipe(res);
  } catch (err) { next(err); }
}

async function deleteAttachment(req, res, next) {
  try {
    const attachment = await fileService.deleteAttachment(parseInt(req.params.fileId, 10));
    if (!attachment) return res.status(404).json({ error: 'Archivo no encontrado' });

    // Verificar acceso
    const request = await requestService.findById(
      attachment.request_id,
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.userId,
      req.user.is_jefe_departamento
    );
    if (!request) return res.status(404).json({ error: 'Solicitud no encontrada' });

    res.json({ message: 'Archivo eliminado' });
  } catch (err) { next(err); }
}

async function remove(req, res, next) {
  try {
    const deleted = await requestService.remove(
      parseInt(req.params.id, 10),
      req.user.role,
      req.user.departmentId,
      req.user.es_jefe,
      req.user.userId,
      req.user.is_jefe_departamento
    );
    res.json({ message: 'Solicitud eliminada con éxito', request: deleted });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

module.exports = {
  extractUploadedFiles,
  getIntakeOptions,
  getAll,
  getById,
  create,
  updateStatus,
  updatePriority,
  assign,
  getAttachmentDownload,
  getAttachmentPreview,
  deleteAttachment,
  remove,
};

