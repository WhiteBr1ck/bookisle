# syntax=docker/dockerfile:1

# ==============================================================================
# Stage 1: Build @bookisle/core, @bookisle/server, and @bookisle/web
# ==============================================================================
FROM node:24-slim AS builder

WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json package-lock.json* tsconfig.base.json ./
COPY packages/core/package.json packages/core/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json

RUN if [ -f package-lock.json ]; then \
      npm ci; \
    else \
      npm install; \
    fi

# Copy workspace source code and compile in dependency order
COPY packages ./packages

RUN npm run build --workspace=@bookisle/core \
 && npm run build --workspace=@bookisle/server \
 && npm run build --workspace=@bookisle/web

# ==============================================================================
# Stage 2: Install lean production-only runtime dependencies
# ==============================================================================
FROM node:24-slim AS prod-deps

WORKDIR /app

COPY package.json package-lock.json* ./
COPY packages/core/package.json packages/core/package.json
COPY packages/server/package.json packages/server/package.json
COPY packages/web/package.json packages/web/package.json

RUN if [ -f package-lock.json ]; then \
      npm ci --omit=dev --workspace=@bookisle/core --workspace=@bookisle/server --include-workspace-root; \
    else \
      npm install --omit=dev --workspace=@bookisle/core --workspace=@bookisle/server --include-workspace-root; \
    fi \
 && npm cache clean --force

# ==============================================================================
# Stage 3: Minimal non-root production runtime (Node 24 + native node:sqlite)
# ==============================================================================
FROM node:24-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3480 \
    HOST=0.0.0.0 \
    DATA_DIR=/data \
    WEB_DIST_DIR=/app/packages/web/dist

# Copy production dependencies and compiled artifacts owned by non-root `node`
COPY --from=prod-deps --chown=node:node /app/package.json ./package.json
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules

COPY --from=builder --chown=node:node /app/packages/core/package.json ./packages/core/package.json
COPY --from=builder --chown=node:node /app/packages/core/dist ./packages/core/dist

COPY --from=builder --chown=node:node /app/packages/server/package.json ./packages/server/package.json
COPY --from=builder --chown=node:node /app/packages/server/dist ./packages/server/dist

COPY --from=builder --chown=node:node /app/packages/web/dist ./packages/web/dist

# Ensure /data exists with `node` ownership before VOLUME declaration so newly
# created Docker named volumes inherit writable non-root permissions, while
# keeping /app read-only to the non-root runtime user.
RUN mkdir -p /data && chown node:node /data

USER node

VOLUME ["/data"]
EXPOSE 3480

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3480/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "packages/server/dist/index.js"]
