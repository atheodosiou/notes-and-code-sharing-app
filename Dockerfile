# ---------- build: frontend + server bundle ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable

# Dependencies first, so code changes don't reinstall everything.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile

COPY shared shared
COPY server server
COPY web web
RUN pnpm build

# Only the server's runtime packages (fastify, better-sqlite3, ...).
RUN pnpm --filter @notes/server deploy --prod --legacy /out

# ---------- run ----------
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_PATH=/data/notes.db \
    BACKUP_DIR=/data/backups \
    WEB_DIST=/app/web
WORKDIR /app

COPY --from=build /out/node_modules ./node_modules
COPY --from=build /out/package.json ./package.json
COPY --from=build /app/server/dist ./dist
COPY --from=build /app/server/drizzle ./drizzle
COPY --from=build /app/web/dist ./web

RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
