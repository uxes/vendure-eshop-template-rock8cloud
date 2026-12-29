FROM node:22-bookworm AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm run build:dashboard && npm prune --omit=dev --no-audit --no-fund && node scripts/slim.js

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libjemalloc2 && rm -rf /var/lib/apt/lists/* \
 && ln -s "$(find /usr/lib -name 'libjemalloc.so.2' | head -1)" /usr/local/lib/libjemalloc.so.2
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/web ./web
# jemalloc and a capped heap keep memory near 260 MiB instead of 650 MiB after large photo uploads.
ENV NODE_ENV=production PORT=8080 VENDURE_DISABLE_TELEMETRY=true UV_THREADPOOL_SIZE=2 \
    LD_PRELOAD=/usr/local/lib/libjemalloc.so.2 MALLOC_CONF=dirty_decay_ms:1000,muzzy_decay_ms:0,narenas:2
USER node
EXPOSE 8080
CMD ["node", "--max-old-space-size=200", "dist/index.js"]
