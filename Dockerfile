# syntax=docker/dockerfile:1
# Frontend: build con Vite y sirve dist con Caddy (proxy /api y /uploads al backend)

FROM docker.io/library/node:22-alpine AS build
WORKDIR /web

COPY package.json package-lock.json ./
# El package-lock del repo puede estar desactualizado; npm install resuelve desde package.json
RUN npm install --no-audit --no-fund

COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public

RUN npm run build

FROM docker.io/library/caddy:alpine
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /web/dist /usr/share/caddy

EXPOSE 7000
