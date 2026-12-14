const userService = require('../services/user.service');

async function getAll(req, res, next) {
  try {
    const users = await userService.findAll();
    res.json({ users });
  } catch (err) { next(err); }
}

async function getById(req, res, next) {
  try {
    const user = await userService.findById(parseInt(req.params.id, 10));
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
    res.json({ user });
  } catch (err) { next(err); }
}

async function getByDepartment(req, res, next) {
  try {
    const users = await userService.getByDepartment(parseInt(req.params.id, 10));
    res.json({ users });
  } catch (err) { next(err); }
}

async function getByArea(req, res, next) {
  try {
    const users = await userService.getByArea(parseInt(req.params.id, 10));
    res.json({ users });
  } catch (err) { next(err); }
}

async function searchRequesters(req, res, next) {
  try {
    const { q } = req.query;
    const requesters = await userService.searchRequesters(q);
    res.json({ requesters });
  } catch (err) { next(err); }
}

const ELEVATED_ROLES_BY_ACTOR = {
  sub_director: new Set(['super_admin', 'admin', 'director']),
  director: new Set(['super_admin']),
  admin: new Set(['super_admin']),
  super_admin: new Set(),
};

function canActorManageRole(actorRole, targetRole) {
  const blocked = ELEVATED_ROLES_BY_ACTOR[actorRole];
  if (!blocked) return false;
  return !blocked.has(targetRole);
}

async function create(req, res, next) {
  try {
    const { fullName, email, password, role } = req.body;
    if (!fullName || !email || !password || !role) {
      return res.status(400).json({ error: 'Todos los campos básicos son requeridos' });
    }
    if (!canActorManageRole(req.user.role, role)) {
      return res.status(403).json({ error: 'No tiene permisos para asignar un rol superior al suyo' });
    }
    const user = await userService.create(req.body);
    res.status(201).json({ user });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'El email ya existe' });
    next(err);
  }
}

async function update(req, res, next) {
  try {
    const targetId = parseInt(req.params.id, 10);
    const existing = await userService.findById(targetId);
    if (!existing) return res.status(404).json({ error: 'Usuario no encontrado' });

    const isSelf = Number(req.user.userId) === Number(targetId);
    if (!isSelf && !canActorManageRole(req.user.role, existing.role)) {
      return res.status(403).json({ error: 'No tiene permisos para modificar un usuario de jerarquía superior' });
    }
    if (req.body.role && req.body.role !== existing.role && !canActorManageRole(req.user.role, req.body.role)) {
      return res.status(403).json({ error: 'No tiene permisos para asignar ese rol' });
    }

    const user = await userService.update(targetId, req.body);
    if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
    res.json({ user });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'El email ya existe' });
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    const targetId = parseInt(req.params.id, 10);
    const existing = await userService.findById(targetId);
    if (!existing) return res.status(404).json({ error: 'Usuario no encontrado' });
    if (!canActorManageRole(req.user.role, existing.role)) {
      return res.status(403).json({ error: 'No tiene permisos para eliminar un usuario de jerarquía superior' });
    }
    await userService.remove(targetId);
    res.json({ message: 'Usuario eliminado' });
  } catch (err) { next(err); }
}

module.exports = { getAll, getById, getByDepartment, getByArea, searchRequesters, create, update, remove };
