#!/bin/sh
set -eu

mkdir -p /app/data /app/backups/tenants /app/uploads/hot-storage

chown -R node:node /app/data /app/backups /app/uploads/hot-storage

chmod 700 /app/data /app/backups /app/backups/tenants
chmod 750 /app/uploads/hot-storage

exec su-exec node "$@"
