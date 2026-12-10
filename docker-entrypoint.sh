#!/bin/sh
set -e

echo "[entrypoint] Running Prisma migrations..."
node src/scripts/prismaWithEnv.js migrate deploy

echo "[entrypoint] Running idempotent seed..."
node prisma/seed.js

echo "[entrypoint] Starting server..."
exec node server.js
