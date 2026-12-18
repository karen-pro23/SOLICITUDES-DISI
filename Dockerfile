# syntax=docker/dockerfile:1
# Frontend: build con Vite y sirve dist con Vite preview (sin nginx)
# El proxy /api y /uploads lo hace Vite preview (ver vite.config.js)

FROM node:22-alpine AS build
WORKDIR /web

COPY package.json package-lock.json ./
# El package-lock del repo puede estar desactualizado; npm install resuelve desde package.json
RUN npm install --no-audit --no-fund

COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public

RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /web
ENV NODE_ENV=production

# Vite preview está en devDependencies: reutilizamos los node_modules del build
# (así no dependemos de NODE_ENV=production, que omitiría vite al instalar).
COPY vite.config.js package.json ./
COPY --from=build /web/node_modules ./node_modules
COPY --from=build /web/dist ./dist

EXPOSE 7000

CMD ["npx", "vite", "preview", "--host", "0.0.0.0", "--port", "7000"]
