# Incidently production image.
#
#   docker build -t incidently .
#   docker run -p 3000:3000 -v incidently-data:/data --env-file .env incidently
#
# Run exactly ONE container: the escalation ticker lives in the server
# process and the database is a SQLite file on the /data volume.

FROM node:22-bookworm-slim AS build
WORKDIR /app
# git: one dependency installs from GitHub. Build tools: fallback if the
# SQLite driver has no prebuilt binary for this platform.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate && npm run build

FROM node:22-bookworm-slim AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    DATABASE_URL=file:/data/incidently.db
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates tini \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /data && chown node:node /data
COPY --from=build --chown=node:node /app ./
RUN chmod +x docker-entrypoint.sh
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["tini", "--", "./docker-entrypoint.sh"]
