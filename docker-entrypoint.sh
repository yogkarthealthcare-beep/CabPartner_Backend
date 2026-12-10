#!/bin/sh
set -e

echo "[entrypoint] Running Prisma migrations..."
npm run prisma:deploy

echo "[entrypoint] Running idempotent seed..."
node prisma/seed.js

echo "[entrypoint] Starting server..."
exec node server.js
