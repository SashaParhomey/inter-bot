# Referral & Rewards Bot

Telegram bot + Mini App for a Telegram channel's subscribers. See `docs/TZ.md` for
the full product spec, and `docs/ENGINEERING.md` for the engineering non-negotiables.

## Stack

| Layer      | Tech                                              |
|-----------|---------------------------------------------------|
| Bot       | Node 20 · TypeScript · grammY · Fastify (webhook) |
| API       | Fastify · Prisma · PostgreSQL · Redis             |
| Webapp    | Vite · React 18 · Framer Motion · TanStack Query  |
| Admin     | Vite · React 18 (scaffold)                        |
| Infra     | Docker Compose · Caddy (prod)                     |
| CI        | GitHub Actions — lint · typecheck · test (needs Postgres) |

Monorepo with `pnpm` workspaces. One `package.json` per app and package.

## First run (local dev)

Requirements: Node ≥20.11, pnpm 9, Docker.

```bash
# 1. Install deps
pnpm install

# 2. Bring up Postgres + Redis
docker compose up -d

# 3. Configure env
cp .env.example .env
# edit .env: set BOT_TOKEN (create a TEST bot via @BotFather),
#            OWNER_TELEGRAM_IDS (your own tg id for admin access)

# 4. Generate Prisma client and apply migrations
pnpm --filter db generate
pnpm --filter db migrate:deploy      # first run; use `pnpm --filter db migrate` when you change the schema

# 5. Seed the "Мишка за 3 друзей" MVP campaign
pnpm --filter db seed

# 6. Run everything in dev mode
pnpm dev
```

This starts:

- `api` on `:3001` — HTTP for webapp + admin
- `bot` on `:3002` — webhook server (set the webhook via Bot API)
- `webapp` on `:5173` — Mini App (dev build)
- `admin` on `:5174` — admin UI (scaffold)

## Exposing a dev bot to Telegram

Telegram only talks to HTTPS endpoints for Mini Apps and webhooks. Use
one of:

- **ngrok** (fastest): `ngrok http 5173` — register that url with
  `@BotFather → Edit Mini App → Web App URL`. For webhook, run
  `ngrok http 3002` in a second terminal and set the webhook:
  ```bash
  curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
    -d "url=https://<ngrok>/webhook" -d "secret_token=<BOT_WEBHOOK_SECRET>"
  ```
  The secret travels in the `X-Telegram-Bot-Api-Secret-Token` header, never in the URL.
- **Cloudflare Tunnel** (stable): same idea, no 2h session cap.

## First end-to-end test

1. Open your test bot in Telegram.
2. Send `/start test` (matches the seeded placement token).
3. Tap "Открыть подарки" — Mini App opens on the campaign card.
4. Tap "Открыть кейс" — points are credited, animation plays, balance
   updates.
5. To test the "3 друзей" flow, repeat with 3 other test accounts and
   invite them via `t.me/<bot>?start=pl_test_ref_<your-user-id>`. Payload
   format: `pl_<placementToken>`, `ref_<userId>`, or `pl_<token>_ref_<userId>`
   (see `packages/shared/src/start-param.ts`). The bot forwards the payload to
   the API on `/start`, so attribution does not depend on how the Mini App is
   opened. (A `web_app` keyboard button does NOT carry a signed `start_param`.)
6. A request should auto-create in the moderation queue after the third
   active friend. Approve it in `apps/admin` (once that UI is built).

## Deploy to a VPS (Hetzner / Contabo)

```bash
# On the VPS (one-time)
apt install docker.io docker-compose-plugin -y
git clone <this-repo> /opt/rewards-bot
cd /opt/rewards-bot
cp .env.example .env    # fill real values
export DOMAIN=your-domain.tld
docker compose -f docker-compose.prod.yml up -d --build

# Point your domain's A/AAAA records at the VPS IP, then Caddy will fetch
# Let's Encrypt certs on first request.

# Set the webhook once Caddy is live:
curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -d "url=https://<DOMAIN>/tg/webhook" -d "secret_token=<BOT_WEBHOOK_SECRET>"
```

The API container applies pending migrations (`prisma migrate deploy`) on every
start. Caddy exposes only `/tg/webhook` of the bot and hides `/api/internal/*`;
bot ↔ api talk over the Docker network, authenticated by `INTERNAL_SECRET`.

## Tests

API integration tests run against a real Postgres and **truncate tables**, so the
database name must end in `_test` (the suite refuses to run otherwise):

```bash
docker compose exec postgres createdb -U inter inter_test
export DATABASE_URL="postgresql://inter:inter@localhost:5432/inter_test?schema=public"
pnpm --filter db migrate:deploy
pnpm test
```

For CI/CD, the GitHub Actions workflow in `.github/workflows/` runs
lint + typecheck + tests on every PR. Add a `deploy.yml` with SSH + 
`docker compose pull && up -d` once you decide on your prod host.

## Repo map

```
rewards-bot/
├── apps/
│   ├── bot/              grammY — Telegram command handlers + webhook
│   ├── api/              Fastify — business logic, DB access
│   ├── webapp/           Vite + React — Mini App for users
│   └── admin/            Vite + React — admin UI
├── packages/
│   ├── db/               Prisma schema + generated client
│   ├── shared/           Zod schemas, constants, error codes
│   └── telegram-auth/    initData HMAC validator (isolated, unit-tested)
├── infra/caddy/          Caddyfile for prod reverse proxy + HTTPS
├── docker-compose.yml           dev (postgres + redis only)
└── docker-compose.prod.yml      prod (everything on VPS)
```

## Where to look first

- Product spec and acceptance: `docs/TZ.md`
- Engineering rules (read before any PR): `docs/ENGINEERING.md`
- DB schema (source of truth for entities): `packages/db/prisma/schema.prisma`
- The one security file we must not break: `packages/telegram-auth/src/index.ts`
- The one business-logic pattern to copy: `apps/api/src/lib/balance.ts`
