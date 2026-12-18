# syntax=docker/dockerfile:1
FROM docker.io/library/node:22-alpine

WORKDIR /app/backend

COPY package.json package-lock.json ./
# package-lock puede estar desactualizado; npm install resuelve desde package.json
RUN npm install --omit=dev --no-audit --no-fund

COPY . .

# Uploads: multer escribe en /app/backend/uploads/tmp y file.service mueve a /app/uploads
RUN mkdir -p /app/backend/uploads/tmp /app/uploads \
    && chmod +x /app/backend/docker-entrypoint.sh

EXPOSE 3001

ENTRYPOINT ["sh", "/app/backend/docker-entrypoint.sh"]
