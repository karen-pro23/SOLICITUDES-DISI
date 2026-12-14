const { Router } = require('express');
const { 
  getAll, getByDepartment, getById, create, update, remove, getAreasByUser 
} = require('../controllers/area.controller');
const { authenticate, requireRole } = require('../middleware/auth.middleware');

const router = Router();

// Todas las rutas requieren autenticación
router.use(authenticate);

// Listado de áreas activas (solo lectura para roles de gestión y flujo)
router.get(
  '/',
  requireRole(['super_admin', 'admin', 'director', 'sub_director', 'recepcion', 'jefe_area', 'jefe_st']),
  getAll
);

// Rutas para jefes (ven áreas de su departamento) — ANTES de /:areaId
router.get('/my-areas', requireRole(['super_admin', 'admin', 'developer', 'jefe_area', 'recepcion']), getAreasByUser);

// Rutas para admin/super_admin
router.get('/department/:departmentId', requireRole(['super_admin', 'admin', 'director', 'sub_director', 'recepcion', 'jefe_area', 'jefe_st']), getByDepartment);
router.post('/', requireRole(['super_admin', 'admin']), create);
router.patch('/:areaId', requireRole(['super_admin', 'admin']), update);
router.delete('/:areaId', requireRole(['super_admin', 'admin']), remove);
router.get('/:areaId', requireRole(['super_admin', 'admin', 'director', 'sub_director', 'recepcion', 'jefe_area', 'jefe_st']), getById);

module.exports = router;
