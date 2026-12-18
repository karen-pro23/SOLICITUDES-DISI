# Deploy seguro en el servidor

Guía operativa para desplegar SOLICITUDES-DISI en `192.168.16.204` sin perder datos, uploads ni el APK.

## Entorno

| Componente | Dato |
|---|---|
| Host | `192.168.16.204` (usuario `rramirez`) |
| Repo | `/home/rramirez/Solicitudes/SOLICITUDES-DISI` |
| Frontend (nginx) | Puerto `8080`, root `.../SOLICITUDES-DISI/dist` |
| API (proxy nginx) | `http://localhost:3001` (`/api/` y `/uploads`) |
| Proceso backend | PM2 app **`backendSol`** |
| Logs PM2 | `/home/rramirez/.pm2/logs/backendSol-{out,error}.log` |
| PostgreSQL | Credenciales en `backend/.env` (`DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) |
| Uploads | `uploads/` (raíz del repo, sin trackear en git) |
| APK | `dist/downloads/` (nginx) y `downloads/` (Express) |

> nginx no necesita reiniciarse para cambios de archivos estáticos. Solo si se toca su configuración.

---

## 0. Antes de empezar

- Confirmar en qué rama/commit está el servidor:
  ```bash
  cd /home/rramirez/Solicitudes/SOLICITUDES-DISI
  git branch --show-current
  git log --oneline -3
  git status --short
  ```
- Si hay cambios locales en el servidor, **no ejecutar `git checkout .`** sin revisar: pueden ser configs o ajustes hechos en producción. Guardarlos con `git stash` o copiarlos antes de continuar.
- Avisar la ventana de deploy. Evitar desplegar en horario de atención si es posible.

---

## 1. Backup (obligatorio antes de migraciones)

```bash
cd /home/rramirez/Solicitudes/SOLICITUDES-DISI

TS=$(date +%Y%m%d-%H%M%S)
BK="backups/deploy-$TS"
mkdir -p "$BK"

# Commit actual, para poder volver
git rev-parse HEAD > "$BK/previous-commit.txt"

# Config y uploads (uploads puede ser grande; sirve para no perder adjuntos)
cp backend/.env "$BK/backend.env"
tar -czf "$BK/uploads.tgz" uploads

# Base de datos (formato custom, restaurable con pg_restore)
set -a; source backend/.env; set +a
PGPASSWORD="$DB_PASSWORD" pg_dump -Fc \
  -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
  -f "$BK/db.dump"

ls -lh "$BK"
```

No seguir si el backup falla.

---

## 2. Actualizar código

```bash
cd /home/rramirez/Solicitudes/SOLICITUDES-DISI
git fetch --all --prune
git pull --ff-only
```

Si el deploy es de una rama específica:

```bash
git checkout <rama>
git pull --ff-only
```

Si `--ff-only` falla, hay historia divergente: **parar** y revisar (`git log --oneline HEAD..origin/<rama>`), no forzar un merge en producción.

---

## 3. Instalar dependencias (solo si cambiaron)

Si el pull modificó `package.json` o lockfiles (`git diff --stat <commit-anterior>..HEAD -- package.json backend/package.json '**/pnpm-lock.yaml' '**/package-lock.json'`):

```bash
cd /home/rramirez/Solicitudes/SOLICITUDES-DISI

# Detectar gestor usado en el servidor
if [ -d node_modules/.pnpm ]; then
  pnpm install --frozen-lockfile
else
  npm ci
fi
```

Para el backend, si instalaron por separado:

```bash
cd backend
# pnpm install --frozen-lockfile   # si usan pnpm
npm ci                             # si usan npm
```

> Error típico: `MODULE_NOT_FOUND` al reiniciar (por ejemplo `nodemailer`). Significa que se está usando código nuevo sin instalar las dependencias nuevas. Correr la instalación y reiniciar.

---

## 4. Migraciones de base de datos

El runner ejecuta **todas** las migraciones SQL cada vez (`backend/src/db/run-migrations.js`) y asume que son idempotentes.

```bash
cd /home/rramirez/Solicitudes/SOLICITUDES-DISI/backend
npm run migrate
```

Buenas prácticas:

- Revisar antes qué migraciones nuevas entran: `ls src/db/migrations | tail`.
- Si el runner falla a mitad de camino, restaurar el backup de DB antes de reintentar (paso 8).
- Nunca editar una migración ya aplicada en producción; agregar una nueva.

---

## 5. Build del frontend

Vite vacía `dist/` en cada build. Como `dist/downloads/` contiene el APK, **preservarlo**:

```bash
cd /home/rramirez/Solicitudes/SOLICITUDES-DISI

# Conservar APKs fuera de dist antes de compilar
mkdir -p downloads
cp -f dist/downloads/*.apk downloads/ 2>/dev/null || true

npx vite build

# Devolver los APKs a dist para nginx
mkdir -p dist/downloads
cp -f downloads/*.apk dist/downloads/ 2>/dev/null || true
```

Alternativa: construir localmente y subir con `rsync`, **nunca** `scp -r` sin exclusión:

```bash
rsync -avz --delete --exclude downloads dist/ \
  rramirez@192.168.16.204:/home/rramirez/Solicitudes/SOLICITUDES-DISI/dist/
```

---

## 6. Reiniciar el backend (PM2)

```bash
pm2 restart backendSol --update-env
pm2 describe backendSol
pm2 logs backendSol --lines 50
```

Verificar que no haya errores de arranque y que quede `online`:

```bash
pm2 status
```

> Si el proceso no existe en PM2 (por ejemplo tras una caída o reinicio del server):
> ```bash
> cd /home/rramirez/Solicitudes/SOLICITUDES-DISI/backend
> pm2 start src/index.js --name backendSol --restart-delay=3000
> pm2 save
> ```

---

## 7. Verificación post-deploy

```bash
# Backend directo y a través de nginx
curl -fsS http://localhost:3001/api/health
curl -fsS http://localhost:8080/api/health
curl -I http://localhost:8080/

# APK descargable
curl -I http://localhost:8080/downloads/solicitudes-disi-v1.0.0-st.apk
```

Probar en la aplicación:

1. Login (admin, recepción, jefe de área, developer, técnico, requester).
2. Listado de solicitudes y filtros por rol.
3. Detalle de solicitud: cambio de estado, comentarios y **adjuntos**.
4. Servicio Técnico (crear, aceptar, rechazar, asignar, cerrar).
5. Módulo de Usuarios y Métricas.
6. Descarga de adjuntos y de APK.

---

## 8. Rollback

### Código (volver al commit previo)

```bash
cd /home/rramirez/Solicitudes/SOLICITUDES-DISI

BK=$(ls -td backups/deploy-* | head -1)
PREV=$(cat "$BK/previous-commit.txt")

git checkout "$PREV"
# si el deploy anterior había cambiado dependencias, reinstalar:
#   pnpm install --frozen-lockfile  (o npm ci)
npx vite build
mkdir -p dist/downloads && cp -f downloads/*.apk dist/downloads/ 2>/dev/null || true
pm2 restart backendSol --update-env
pm2 logs backendSol --lines 50
```

> Para volver a la rama: `git checkout <rama>`.

### Base de datos (solo si una migración dejó datos inconsistentes)

```bash
cd /home/rramirez/Solicitudes/SOLICITUDES-DISI
BK=$(ls -td backups/deploy-* | head -1)

pm2 stop backendSol

set -a; source backend/.env; set +a
PGPASSWORD="$DB_PASSWORD" pg_restore --clean --if-exists \
  -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" \
  "$BK/db.dump"

pm2 start backendSol
```

Advertencia: `pg_restore --clean` sobrescribe la base actual. Confirmar que no haya escrituras en curso y que el backup sea el correcto antes de ejecutarlo.

---

## APK (Android / Capacitor)

El APK se compila en la máquina de desarrollo (el servidor no necesita Android SDK):

```bash
npx vite build
npx cap sync android
cd android && ./gradlew assembleDebug
```

Subirlo:

```bash
scp android/app/build/outputs/apk/debug/app-debug.apk \
  rramirez@192.168.16.204:/home/rramirez/Solicitudes/SOLICITUDES-DISI/downloads/solicitudes-disi-v1.0.0-st.apk
ssh rramirez@192.168.16.204 \
  "cp /home/rramirez/Solicitudes/SOLICITUDES-DISI/downloads/solicitudes-disi-v1.0.0-st.apk \
      /home/rramirez/Solicitudes/SOLICITUDES-DISI/dist/downloads/"
```

---

## Errores comunes

| Síntoma | Causa | Solución |
|---|---|---|
| `MODULE_NOT_FOUND` al reiniciar | Se actualizó código con dependencias nuevas sin instalar | `npm ci` / `pnpm install` y `pm2 restart backendSol` |
| APK da 404 tras deploy | `vite build` vació `dist/downloads` | Copiar el APK de `downloads/` a `dist/downloads/` |
| `502` en `/api` | Backend caído o puerto incorrecto | `pm2 logs backendSol`, verificar `PORT=3001` |
| `503` en `/api/health` | PostgreSQL inaccesible | Verificar servicio postgres y credenciales en `backend/.env` |
| Migración falla | SQL no idempotente / datos previos | Restaurar backup DB y corregir migración |
