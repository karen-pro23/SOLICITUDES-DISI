const { Router } = require('express');
const { requireRole } = require('../middleware/auth.middleware');
const {
  getSystems, createSystem, updateSystem, deleteSystem,
  getModules, createModule, updateModule, deleteModule,
  getRequestTypes, createRequestType, updateRequestType, deleteRequestType,
  getDepartments, createDepartment, updateDepartment, deleteDepartment, getMetrics,
} = require('../controllers/admin.controller');

const router = Router();

const READ_CATALOG_ROLES = [
  'super_admin', 'admin', 'director', 'sub_director', 'jefe_area', 'jefe_st',
];
const CATALOG_MUTATION_ROLES = ['super_admin', 'admin', 'director'];
const SYSTEM_MODULE_MUTATION_ROLES = ['super_admin', 'admin', 'director', 'sub_director'];

// Catálogo de departamentos: de lectura para los roles de trabajo (lo necesita
// el modal de asignación, el formulario y la gestión de áreas). Las mutaciones
// de abajo siguen siendo solo de administración y dirección.
router.get('/departments', requireRole(
  'super_admin', 'admin', 'director', 'sub_director',
  'recepcion', 'jefe_area', 'jefe_st', 'developer', 'tecnico'
), getDepartments);

// Sistemas
router.get('/systems', requireRole(READ_CATALOG_ROLES), getSystems);
router.post('/systems', requireRole(SYSTEM_MODULE_MUTATION_ROLES), createSystem);
router.put('/systems/:id', requireRole(SYSTEM_MODULE_MUTATION_ROLES), updateSystem);
router.delete('/systems/:id', requireRole(SYSTEM_MODULE_MUTATION_ROLES), deleteSystem);

// Módulos
router.get('/modules', requireRole(READ_CATALOG_ROLES), getModules);
router.post('/modules', requireRole(SYSTEM_MODULE_MUTATION_ROLES), createModule);
router.put('/modules/:id', requireRole(SYSTEM_MODULE_MUTATION_ROLES), updateModule);
router.delete('/modules/:id', requireRole(SYSTEM_MODULE_MUTATION_ROLES), deleteModule);

// Tipos de solicitud
router.get('/request-types', requireRole(READ_CATALOG_ROLES), getRequestTypes);
router.post('/request-types', requireRole(CATALOG_MUTATION_ROLES), createRequestType);
router.put('/request-types/:id', requireRole(CATALOG_MUTATION_ROLES), updateRequestType);
router.delete('/request-types/:id', requireRole(CATALOG_MUTATION_ROLES), deleteRequestType);

// Departamentos (mutaciones)
router.post('/departments', requireRole(CATALOG_MUTATION_ROLES), createDepartment);
router.put('/departments/:id', requireRole(CATALOG_MUTATION_ROLES), updateDepartment);
router.delete('/departments/:id', requireRole(CATALOG_MUTATION_ROLES), deleteDepartment);

// Métricas (solo roles globales)
router.get('/metrics', requireRole('super_admin', 'admin', 'director', 'sub_director'), getMetrics);

module.exports = router;
