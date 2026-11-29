FROM node:22-alpine

WORKDIR /app

# Copia exclusivamente os contratos de tipos compartilhados (@shared/events)
COPY packages/shared-events ./packages/shared-events

# Copia apenas o modulo isolado pdv-service
COPY services/pdv-service/package*.json ./services/pdv-service/
WORKDIR /app/services/pdv-service
RUN npm install --legacy-peer-deps

COPY services/pdv-service/src ./src

RUN mkdir -p /app/data && chown -R node:node /app
USER node

ENV NODE_ENV=production
ENV PDV_PORT=4001
ENV PDV_DB_PATH=/app/data/pdv-service.db.json
ENV EVENT_BROKER_DIR=/app/data/event-broker
ENV NODE_OPTIONS="--max-old-space-size=256"

EXPOSE 4001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PDV_PORT||4001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npx", "tsx", "src/index.ts"]
