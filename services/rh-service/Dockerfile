# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO DE RH, CARGOS & PONTO (rh-service)
# Build a partir da propria diretoria: docker build services/rh-service
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

# Copia e instala dependencias exclusivamente do rh-service
COPY package*.json ./
RUN npm install --no-audit --no-fund

COPY src ./src

RUN mkdir -p /app/data && chown -R node:node /app

USER node

ENV NODE_ENV=production
ENV RH_PORT=4006
ENV RH_DB_PATH=/app/data/rh-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4006

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.RH_PORT||4006)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
