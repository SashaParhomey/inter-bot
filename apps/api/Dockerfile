# syntax=docker/dockerfile:1.7
FROM node:20-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
COPY packages/telegram-auth/package.json packages/telegram-auth/
RUN pnpm install --frozen-lockfile --filter "api..."

FROM deps AS build
COPY . .
RUN pnpm --filter db generate
RUN pnpm --filter api typecheck

# Workspace packages (db, shared, telegram-auth) are consumed as TypeScript
# sources, so plain `node dist/…` cannot run them. The API runs under tsx.
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
WORKDIR /app/apps/api
EXPOSE 3001
# Apply pending migrations, then start. `migrate deploy` is safe to run on every boot.
CMD ["sh", "-c", "../../packages/db/node_modules/.bin/prisma migrate deploy --schema ../../packages/db/prisma/schema.prisma && exec node_modules/.bin/tsx src/index.ts"]
