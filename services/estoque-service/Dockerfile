FROM node:22-alpine

WORKDIR /app

# Copia exclusivamente os contratos de tipos compartilhados (@shared/events)
COPY packages/shared-events ./packages/shared-events

# Copia apenas o modulo isolado estoque-service
COPY services/estoque-service/package*.json ./services/estoque-service/
WORKDIR /app/services/estoque-service
RUN npm install --legacy-peer-deps

COPY services/estoque-service/src ./src

RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV NODE_ENV=production
ENV ESTOQUE_PORT=4002
ENV ESTOQUE_DB_PATH=/app/data/estoque-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4002

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.ESTOQUE_PORT||4002)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
