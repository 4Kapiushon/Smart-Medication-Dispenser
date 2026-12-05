# Production image: the API serves the built web app on the same origin.
#   docker build -t dispenser .
#   docker compose -f docker-compose.prod.yml up --build      (local production test, see docs/deployment.md)
# Every setting comes from environment variables at run time; nothing secret is baked into the image.

# ---- 1. web app (frontend/dist) -------------------------------------------------------------
FROM node:22-bookworm-slim AS web
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- 2. API (backend/dist) ------------------------------------------------------------------
FROM node:22-bookworm-slim AS api
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ ./
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ---- 3. runtime -----------------------------------------------------------------------------
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=8080 \
    STATIC_DIR=/app/public \
    NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app/backend
COPY --from=api --chown=node:node /app/backend/package.json ./
COPY --from=api --chown=node:node /app/backend/node_modules ./node_modules
COPY --from=api --chown=node:node /app/backend/dist ./dist
COPY --from=api --chown=node:node /app/backend/prisma ./prisma
COPY --from=web --chown=node:node /app/frontend/dist /app/public
COPY --chown=node:node docker/entrypoint.sh /app/entrypoint.sh
# `npm run create-admin` runs the compiled script here (tsx is a dev tool and not in the image)
RUN npm pkg set scripts.create-admin="node dist/scripts/create-admin.js" && chmod +x /app/entrypoint.sh
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["/app/entrypoint.sh"]
