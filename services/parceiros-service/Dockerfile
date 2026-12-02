FROM node:22-alpine

WORKDIR /app

COPY packages/shared-events /app/packages/shared-events
COPY services/parceiros-service/package.json /app/services/parceiros-service/package.json

WORKDIR /app/services/parceiros-service
RUN npm install --omit=dev || true

COPY services/parceiros-service/src /app/services/parceiros-service/src

ENV NODE_ENV=production
ENV PARCEIROS_PORT=4011
ENV PARCEIROS_DB_PATH=/data/parceiros-service.db.json
ENV EVENT_BROKER_DIR=/broker

RUN mkdir -p /data /broker && chown -R node:node /app /data /broker
USER node

EXPOSE 4011

CMD ["npx", "tsx", "src/index.ts"]
