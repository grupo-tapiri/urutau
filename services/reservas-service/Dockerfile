# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO DE RESERVAS & SALAO (reservas-service)
# Build a partir da raiz do monorepo: docker build -f services/reservas-service/Dockerfile .
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

# Copia apenas os contratos puros de eventos (zero acoplamento com outros servicos)
COPY packages/shared-events ./packages/shared-events

# Copia e instala dependencias exclusivamente do reservas-service
COPY services/reservas-service/package*.json ./services/reservas-service/
RUN cd services/reservas-service && npm install --no-audit --no-fund

COPY services/reservas-service/src ./services/reservas-service/src

RUN mkdir -p /app/data && chown -R node:node /app

USER node
WORKDIR /app/services/reservas-service

ENV NODE_ENV=production
ENV RESERVAS_PORT=4005
ENV RESERVAS_DB_PATH=/app/data/reservas-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4005

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4005/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
