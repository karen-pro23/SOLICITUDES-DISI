import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Destino del backend para el proxy de /api y /uploads.
// En Docker (podman-compose) se pasa API_PROXY_TARGET=http://backend:3001.
// En local (pnpm dev / vite preview) cae a http://localhost:3001.
const API_TARGET = process.env.API_PROXY_TARGET || 'http://localhost:3001';

// Hosts permitidos por Vite (>=5.4.12). Va detrás de nginx (NginxProxyGuard),
// que envía el Host real (ej. solicitudes.local), así que por defecto permitimos
// cualquiera. Para restringir: ALLOWED_HOSTS="solicitudes.local,otro.local".
const allowedHosts = process.env.ALLOWED_HOSTS
  ? process.env.ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean)
  : true;

const proxy = {
  '/api': {
    target: API_TARGET,
    changeOrigin: true,
  },
  '/uploads': {
    target: API_TARGET,
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5271,
    strictPort: true,
    proxy,
    allowedHosts,
  },
  // Servidor de producción sin nginx: `vite preview` sirve dist/ y hace el proxy
  preview: {
    host: true,
    port: 7000,
    strictPort: true,
    proxy,
    allowedHosts,
  },
});
