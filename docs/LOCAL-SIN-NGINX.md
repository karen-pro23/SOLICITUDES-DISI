# Modo local sin nginx

Esta rama (`feat/local-sin-nginx`) reemplaza **nginx** por **Vite preview** para servir
el frontend dentro del contenedor `web`. El proxy de `/api` y `/uploads` ahora lo hace
Vite (`preview.proxy` en `vite.config.js`) en vez de nginx.

## Qué cambió

| Antes | Ahora |
|---|---|
| `Dockerfile` raíz: `alpine` + `nginx` sirviendo `dist/` | `node:22-alpine` + `vite preview` sirviendo `dist/` |
| `docker/nginx.conf` (proxy + SPA fallback) | Eliminado. Lo cubre `vite.config.js` (`preview.proxy`) |
| Puertos publicados `0.0.0.0` | Publicados solo en `127.0.0.1` (uso local) |

`vite preview` sirve el `dist/` y hace fallback a `index.html` para rutas del
Router, e incluye los archivos estáticos como `dist/downloads/*.apk`.

## Puertos

| Servicio | Host | Contenedor |
|---|---|---|
| web (Vite preview) | `0.0.0.0:7000` | `7000` |
| backend (Express) | `0.0.0.0:7001` | `3001` |
| db (PostgreSQL) | no publicado (red interna) | `5432` |

> La base de datos **no** se publica al host para evitar choques con otros
> proyectos que ya usan el `5432` local. Si la necesitas desde fuera, agrega
> `ports: ["127.0.0.1:5439:5432"]` al servicio `db`.

Se pueden sobreescribir con `BIND_IP` / `WEB_PORT` / `API_PORT`:

- `BIND_IP` (por defecto `0.0.0.0`): interfaz del host donde se publican los puertos.
  - `0.0.0.0` → accesible por la IP del servidor en la LAN (ej. `http://192.168.15.137:7000`).
  - `127.0.0.1` → solo loopback (útil si lo expone otro proxy como NginxProxyGuard).
- Ejemplo restringido: `BIND_IP=127.0.0.1 WEB_PORT=7000 podman-compose up -d`.

## Levantar con podman / docker

```bash
# desde la raíz del repo
podman-compose up -d --build      # o: docker compose up -d --build
podman-compose ps
```

Abrir: http://localhost:7000

Verificar:

```bash
curl -fsS http://localhost:7001/api/health          # backend directo
curl -fsS http://localhost:7000/api/health          # backend vía Vite preview
curl -I  http://localhost:7000/
```

Bajar:

```bash
podman-compose down          # conserva volúmenes (datos/uploads)
podman-compose down -v       # borra también volúmenes
```

## Sin contenedores (desarrollo)

```bash
pnpm install
pnpm dev        # Vite dev (5271) + backend (3001) + db debe estar corriendo aparte
```

El proxy de desarrollo apunta por defecto a `http://localhost:3001`. Para
apuntar a otro backend:

```bash
API_PROXY_TARGET=http://localhost:7001 pnpm dev:frontend
```
