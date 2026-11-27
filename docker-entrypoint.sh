#!/bin/sh
set -eu

export HOME=/home/node

mkdir -p /home/node /app/data /app/backups/tenants /app/uploads/hot-storage

chown node:node /home/node || true
chown -R node:node /app/data /app/backups /app/uploads/hot-storage || true

chmod 700 /app/data /app/backups /app/backups/tenants || true
chmod 750 /app/uploads/hot-storage || true

exec su-exec node "$@"
