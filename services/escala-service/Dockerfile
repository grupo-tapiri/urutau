# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO DE ESCALAS & TURNOS (escala-service)
# Build a partir da raiz do monorepo: docker build -f services/escala-service/Dockerfile .
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

# Copia apenas os contratos puros de eventos (zero acoplamento com outros servicos)
COPY packages/shared-events ./packages/shared-events

# Copia e instala dependencias exclusivamente do escala-service
COPY services/escala-service/package*.json ./services/escala-service/
RUN cd services/escala-service && npm install --no-audit --no-fund

COPY services/escala-service/src ./services/escala-service/src

RUN mkdir -p /app/data && chown -R node:node /app

USER node
WORKDIR /app/services/escala-service

ENV NODE_ENV=production
ENV ESCALA_PORT=4004
ENV ESCALA_DB_PATH=/app/data/escala-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4004

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4004/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
