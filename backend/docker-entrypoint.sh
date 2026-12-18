#!/bin/sh
set -e

echo "[backend] Aplicando migraciones..."
npm run migrate

if [ "${SEED_ON_START:-true}" = "true" ]; then
  echo "[backend] Ejecutando seed..."
  npm run seed
fi

echo "[backend] Iniciando servidor en el puerto ${PORT:-3001}..."
exec node src/index.js
