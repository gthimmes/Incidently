#!/bin/sh
# Apply any pending database migrations, then start the server.
set -e
npx prisma migrate deploy
exec npx next start -H 0.0.0.0 -p "${PORT:-3000}"
