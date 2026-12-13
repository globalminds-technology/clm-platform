# syntax=docker/dockerfile:1
# CLM backend (NestJS control plane). Build from the repository root:
#   docker build -f apps/backend/Dockerfile -t clm-backend .
#
# Runs as the unprivileged `node` user. Migrations run on start by default
# (DB_AUTO_MIGRATE); to run them as a separate release step instead:
#   docker run --rm --env-file prod.env clm-backend node dist/cli/migrate.js
#   ...and start the service with DB_AUTO_MIGRATE=false.

FROM node:22-bookworm-slim AS build
ENV CI=true
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter "@clm/backend..."
RUN pnpm --filter "@clm/backend^..." run build \
 && pnpm --filter @clm/backend run build
# Production dependencies only, workspace packages copied in (no symlinks).
RUN pnpm --filter @clm/backend deploy --prod --legacy /out

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=4000 \
    SHUTDOWN_DRAIN_SECONDS=10
WORKDIR /app/apps/backend
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /repo/apps/backend/dist ./dist
COPY --from=build --chown=node:node /repo/apps/backend/migrations ./migrations
# Served to customers by the gateway ingress endpoints (paths resolve from dist/).
COPY --from=build --chown=node:node /repo/apps/gateway/scripts /app/apps/gateway/scripts
COPY --from=build --chown=node:node /repo/apps/gateway/runner.js /app/apps/gateway/runner.js
COPY --from=build --chown=node:node /repo/infra/cloudformation /app/infra/cloudformation
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health/liveness').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
