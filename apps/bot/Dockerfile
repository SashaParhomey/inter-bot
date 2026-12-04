# syntax=docker/dockerfile:1.7
FROM node:20-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/bot/package.json apps/bot/
RUN pnpm install --frozen-lockfile --filter bot

FROM deps AS build
COPY . .
RUN pnpm --filter bot build

# pnpm links dependencies into apps/bot/node_modules, so the whole tree has to
# be carried into the runtime image (copying only the root node_modules breaks
# module resolution).
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
WORKDIR /app/apps/bot
EXPOSE 3002
CMD ["node", "dist/index.js"]
