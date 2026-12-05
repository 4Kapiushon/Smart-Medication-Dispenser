#!/bin/sh
# Container start: apply database migrations, optionally create the first admin, start the API.
set -e

echo "[start] applying database migrations"
npx --no-install prisma migrate deploy

# First deploy: set ADMIN_EMAIL and ADMIN_PASSWORD, deploy once, then delete ADMIN_PASSWORD.
# --if-missing never changes an existing account.
if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_PASSWORD" ]; then
  node dist/scripts/create-admin.js --if-missing
fi

# exec: node becomes PID 1 and receives SIGTERM directly (graceful shutdown in src/server.ts)
exec node dist/src/server.js
