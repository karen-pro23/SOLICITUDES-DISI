# syntax=docker/dockerfile:1
# Frontend: build con Vite y sirve dist con nginx (proxy /api y /uploads al backend)

FROM node:22-alpine AS build
WORKDIR /web

COPY package.json package-lock.json ./
# El package-lock del repo puede estar desactualizado; npm install resuelve desde package.json
RUN npm install --no-audit --no-fund

COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public

RUN npm run build

FROM alpine:3.20
RUN apk add --no-cache nginx
COPY docker/nginx.conf /etc/nginx/http.d/default.conf
COPY --from=build /web/dist /usr/share/nginx/html

EXPOSE 7000
CMD ["nginx", "-g", "daemon off;"]
