# Engineering rules

Telegram bot + Mini App for a Telegram channel's subscribers. Gift distribution via
subscription checks, referrals, free starter case, points economy, admin
moderation queue. Full product spec in `docs/TZ.md`.

## Architecture at a glance

- `apps/bot` — grammY bot. Only Telegram-facing: /start, deep links, webhook.
  No business logic beyond "forward to API".
- `apps/api` — Fastify HTTP. All business logic lives here. Serves webapp +
  admin. Validates Telegram initData on every request.
- `apps/webapp` — Vite + React Mini App for users.
- `apps/admin` — Vite + React admin panel for owner/moderators.
- `packages/db` — Prisma schema + generated client. Single source of truth
  for all entities.
- `packages/shared` — Zod schemas, TS types, constants (points rules,
  limits). Shared between api, webapp, admin.
- `packages/telegram-auth` — HMAC validation of Telegram initData. Isolated
  so it can be unit-tested without the rest.

## Non-negotiables (every PR is reviewed against these)

**Security.**
1. Every HTTP request from webapp or admin MUST pass through
   `apps/api/src/plugins/auth.ts`. It validates signed Telegram initData
   (HMAC over bot token), rejects data older than 24h, extracts user id
   from it — never from the request body.
2. Admin role is checked server-side in `apps/api/src/plugins/admin-auth.ts`
   against `user.role` in DB. Frontend "hide admin tab" is UX, not security.
3. Bot token lives only in `.env` on the server. It is never bundled into
   webapp or admin. The only place `process.env.BOT_TOKEN` appears is in
   `apps/bot` and `packages/telegram-auth`.
4. No personal data in URL params. Deep-link payloads are opaque ids only.

**Data integrity (balance and gift inventory).**
5. Every operation that changes `user.balance`, `gift_instance.remaining`,
   or creates a `request` MUST use the helper in
   `apps/api/src/lib/balance.ts`. That helper runs inside a Prisma
   transaction with `SELECT FOR UPDATE` on the affected row and writes a
   row to `balance_op` with reason + idempotency key.
6. Every bonus, case open, and request creation has an `idempotency_key`
   (unique index in DB). Re-posting the same key is a no-op that returns
   the original result.
7. Task completions are recorded with the task's `version_id`. When admin
   edits a task's rules, a NEW version is created; existing completions
   keep the version they were granted under.

**Referrals.**
8. First `/start` with a referral payload binds the user to that referrer
   forever. Subsequent /starts, username changes, different links — ignored.
9. Self-referral is detected and rejected at the API layer, not DB layer.

**Admin audit.**
10. Every moderator action (approve, reject, mark delivered, edit rules,
    balance correction) writes a row to `moderator_action` with
    `actor_id`, `before`, `after`, `reason`. Use `writeAudit()` in
    `apps/api/src/lib/audit.ts`.

## Conventions

- Language: TypeScript strict, Node 20, ES2022. No `any` without a TODO
  comment explaining the escape.
- API responses: `{ ok: true, data }` or `{ ok: false, error: { code, message } }`.
  Error codes are enum in `packages/shared/src/errors.ts`.
- All API inputs are parsed by Zod schemas from `packages/shared/src/zod.ts`.
  Never trust untyped body.
- Logging: Pino. Request id is attached by Fastify and logged on every line.
- Time: store UTC in DB. Display in Telegram user's locale on frontend.
- Money and points: integers only. Points are a plain `Int` column, never
  float. Stars cost tracked separately.

## Workflow when adding a feature

1. Add Zod schema to `packages/shared` first.
2. Update Prisma schema if entities change. Create a migration
   (`pnpm --filter db migrate dev`).
3. Implement API route behind auth plugin.
4. Add component in webapp/admin.
5. Write integration test for the happy path + at least one of:
   double-submit, expired initData, insufficient balance, exhausted
   gift inventory (whichever applies).

## When editing code in this repo

- Read `packages/db/prisma/schema.prisma` before touching any entity.
- Run eslint, `prisma validate` and `tsc` before pushing. If they fail, fix
  the cause — don't disable the checks.

## Non-goals (don't drift)

- No payments inside the bot. No Stars purchase. No case-opening for money.
- No Web3 / tokens beyond Telegram-native gifts and NFT-gift transfers.
- No scraping Telegram channel data beyond what Bot API exposes.
