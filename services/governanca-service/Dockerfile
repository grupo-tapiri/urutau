# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO DE GOVERNANCA & AUDITORIA (governanca-service)
# Build a partir da raiz do monorepo: docker build -f services/governanca-service/Dockerfile .
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

# Copia apenas os contratos puros de eventos (zero acoplamento com outros servicos)
COPY packages/shared-events ./packages/shared-events

# Copia e instala dependencias exclusivamente do governanca-service
COPY services/governanca-service/package*.json ./services/governanca-service/
RUN cd services/governanca-service && npm install --no-audit --no-fund

COPY services/governanca-service/src ./services/governanca-service/src

RUN mkdir -p /app/data && chown -R node:node /app

USER node
WORKDIR /app/services/governanca-service

ENV NODE_ENV=production
ENV GOVERNANCA_PORT=4007
ENV GOVERNANCA_DB_PATH=/app/data/governanca-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4007

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4007/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
