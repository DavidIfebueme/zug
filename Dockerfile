FROM node:24.22.1-bookworm-slim AS web

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY vendor ./vendor
COPY packages ./packages
COPY apps/web ./apps/web

RUN pnpm install --frozen-lockfile --filter @zug/web...
RUN pnpm --filter @zug/web build

FROM node:24.22.1-bookworm-slim

WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends util-linux \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY vendor ./vendor
COPY packages ./packages
COPY apps/server ./apps/server
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --frozen-lockfile --filter @zug/server...

COPY --from=web /app/apps/web/dist ./apps/web/dist

ENV NODE_ENV=production
EXPOSE 8787

CMD ["pnpm", "--filter", "@zug/server", "start"]
