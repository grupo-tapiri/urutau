# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO DE AGENDAMENTO DE CONSULTAS/SERVICOS
# Separado do reservas-service (salao/mesas). Focado em clinicas e autonomos.
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

COPY packages/shared-events ./packages/shared-events
COPY services/agendamento-service/package*.json ./services/agendamento-service/
RUN cd services/agendamento-service && npm install --no-audit --no-fund

COPY services/agendamento-service/src ./services/agendamento-service/src

RUN mkdir -p /app/data && chown -R node:node /app

USER node
WORKDIR /app/services/agendamento-service

ENV NODE_ENV=production
ENV AGENDAMENTO_PORT=4009
ENV AGENDAMENTO_DB_PATH=/app/data/agendamento-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4009

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4009/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
