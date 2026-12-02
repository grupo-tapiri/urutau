FROM node:22-alpine

WORKDIR /app

COPY packages/shared-events /app/packages/shared-events
COPY services/talentos-service/package.json /app/services/talentos-service/package.json

WORKDIR /app/services/talentos-service
RUN npm install --omit=dev || true

COPY services/talentos-service/src /app/services/talentos-service/src

ENV NODE_ENV=production
ENV TALENTOS_PORT=4010
ENV TALENTOS_DB_PATH=/data/talentos-service.db.json
ENV EVENT_BROKER_DIR=/broker

RUN mkdir -p /data /broker && chown -R node:node /app /data /broker
USER node

EXPOSE 4010

CMD ["npx", "tsx", "src/index.ts"]
