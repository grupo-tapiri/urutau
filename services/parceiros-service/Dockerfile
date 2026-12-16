# ==============================================================================
# URUTAU ERP — MICROSSERVICO AUTONOMO DE REDE B2B & PARCEIROS (parceiros-service)
# Build a partir da propria diretoria: docker build services/parceiros-service
# ==============================================================================
FROM node:22-alpine

WORKDIR /app

# Copia e instala dependencias exclusivamente do parceiros-service
COPY package*.json ./
RUN npm install --no-audit --no-fund

COPY src ./src

RUN mkdir -p /app/data && chown -R node:node /app

USER node

ENV NODE_ENV=production
ENV PARCEIROS_PORT=4011
ENV PARCEIROS_DB_PATH=/app/data/parceiros-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4011

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PARCEIROS_PORT||4011)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
