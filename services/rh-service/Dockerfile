# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO DE RH, CARGOS & PONTO (rh-service)
# Build a partir da raiz do monorepo: docker build -f services/rh-service/Dockerfile .
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

# Copia apenas os contratos puros de eventos (zero acoplamento com outros servicos)
COPY packages/shared-events ./packages/shared-events

# Copia e instala dependencias exclusivamente do rh-service
COPY services/rh-service/package*.json ./services/rh-service/
RUN cd services/rh-service && npm install --no-audit --no-fund

COPY services/rh-service/src ./services/rh-service/src

RUN mkdir -p /app/data && chown -R node:node /app

USER node
WORKDIR /app/services/rh-service

ENV NODE_ENV=production
ENV RH_PORT=4006
ENV RH_DB_PATH=/app/data/rh-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4006

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4006/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
