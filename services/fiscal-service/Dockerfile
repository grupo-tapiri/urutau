# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO FISCAL NFC-e SOB DEMANDA (fiscal-service)
# 100% em nuvem (Focus NFe / PlugNotas), zero emissao automatica no fechamento
# Build a partir da raiz do monorepo: docker build -f services/fiscal-service/Dockerfile .
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

# Copia apenas os contratos puros de eventos (zero acoplamento com outros servicos)
COPY packages/shared-events ./packages/shared-events

# Copia e instala dependencias exclusivamente do fiscal-service
COPY services/fiscal-service/package*.json ./services/fiscal-service/
RUN cd services/fiscal-service && npm install --no-audit --no-fund

COPY services/fiscal-service/src ./services/fiscal-service/src

RUN mkdir -p /app/data && chown -R node:node /app

USER node
WORKDIR /app/services/fiscal-service

ENV NODE_ENV=production
ENV FISCAL_PORT=4008
ENV FISCAL_DB_PATH=/app/data/fiscal-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV FISCAL_PROVIDER=focus_nfe
ENV FISCAL_PROVIDER_MODE=simulado
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4008

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4008/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
