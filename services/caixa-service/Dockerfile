# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO DE CAIXA & FECHAMENTO (caixa-service)
# Build a partir da raiz do monorepo: docker build -f services/caixa-service/Dockerfile .
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

# Copia apenas os contratos puros de eventos (zero acoplamento com outros servicos)
COPY packages/shared-events ./packages/shared-events

# Copia e instala dependencias exclusivamente do caixa-service
COPY services/caixa-service/package*.json ./services/caixa-service/
RUN cd services/caixa-service && npm install --no-audit --no-fund

COPY services/caixa-service/src ./services/caixa-service/src

RUN mkdir -p /app/data && chown -R node:node /app

USER node
WORKDIR /app/services/caixa-service

ENV NODE_ENV=production
ENV CAIXA_PORT=4003
ENV CAIXA_DB_PATH=/app/data/caixa-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4003

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4003/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
