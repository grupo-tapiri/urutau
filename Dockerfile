FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --legacy-peer-deps; else npm install --legacy-peer-deps; fi
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
RUN apk update && apk upgrade --no-cache openssl && \
    apk add --no-cache su-exec && \
    (deluser --remove-home alpine 2>/dev/null || true) && \
    (deluser --remove-home guest 2>/dev/null || true) && \
    mkdir -p /app/data /app/backups/tenants /app/uploads/hot-storage && \
    chown -R node:node /app
COPY --chown=node:node package*.json ./
COPY --chown=node:node --from=builder /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/dist ./dist
COPY --chown=node:node . .
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh && \
    chmod 700 /app/data /app/backups /app/backups/tenants && \
    chmod 750 /app/uploads/hot-storage

ENV NODE_ENV=production
ENV PORT=3000
VOLUME ["/app/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["npm", "start"]
