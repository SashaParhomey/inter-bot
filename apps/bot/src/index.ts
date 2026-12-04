/**
 * Telegram bot — thin layer. Every business decision happens in apps/api.
 *
 * Responsibilities here, and nothing more:
 *   - /start: forward {telegram id, deep-link payload, was-already-a-member}
 *     to the API, then show the Mini App button
 *   - channel membership via Bot API getChatMember (the bot is a channel
 *     admin and the ONLY holder of BOT_TOKEN besides telegram-auth)
 *   - (next) notification push when a request is approved/delivered
 *
 * HTTP surface:
 *   POST /webhook                    Telegram updates (secret_token header)
 *   POST /internal/check-subscription  api -> bot, shared secret. NOT proxied
 *                                      publicly (see infra/caddy/Caddyfile).
 *   GET  /health
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { Bot, InlineKeyboard, webhookCallback } from "grammy";
import Fastify from "fastify";

const BOT_TOKEN = required("BOT_TOKEN");
const WEBAPP_URL = required("WEBAPP_URL");
const BOT_WEBHOOK_SECRET = required("BOT_WEBHOOK_SECRET");
const TG_CHANNEL_ID = required("TG_CHANNEL_ID");
const API_INTERNAL_URL = required("API_INTERNAL_URL");
const INTERNAL_SECRET = required("INTERNAL_SECRET");

const SECRET_HEADER = "x-internal-secret";
const PAYLOAD_RE = /^[A-Za-z0-9_-]{1,64}$/;

type MemberStatus = "member" | "not_member" | "unknown";

export const bot = new Bot(BOT_TOKEN);
const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });

// ─── Bot API helpers ─────────────────────────────────────────────────────────

const channelId: string | number = /^-?\d+$/.test(TG_CHANNEL_ID) ? Number(TG_CHANNEL_ID) : TG_CHANNEL_ID;

async function memberStatus(userId: number): Promise<MemberStatus> {
  try {
    const m = await bot.api.getChatMember(channelId, userId);
    switch (m.status) {
      case "creator":
      case "administrator":
      case "member":
        return "member";
      case "restricted":
        return m.is_member ? "member" : "not_member";
      default:
        return "not_member"; // left | kicked
    }
  } catch (err) {
    // Telegram hiccup or bot not an admin: say "unknown", never guess.
    app.log.warn({ err, userId }, "getChatMember failed");
    return "unknown";
  }
}

async function forwardStart(body: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${API_INTERNAL_URL}/internal/bot/start`, {
    method: "POST",
    headers: { "content-type": "application/json", [SECRET_HEADER]: INTERNAL_SECRET },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`api /internal/bot/start -> ${res.status}`);
}

// ─── Handlers ────────────────────────────────────────────────────────────────

bot.command("start", async (ctx) => {
  const from = ctx.from;
  if (!from) return;

  const raw = typeof ctx.match === "string" ? ctx.match.trim() : "";
  const payload = PAYLOAD_RE.test(raw) ? raw : undefined;

  // Membership BEFORE we offer the subscribe step: needed to tell new
  // subscribers from people who were already in the channel (TZ §6).
  const pre = await memberStatus(from.id);

  try {
    await forwardStart({
      telegramId: String(from.id),
      ...(from.username ? { username: from.username } : {}),
      ...(from.first_name ? { firstName: from.first_name } : {}),
      ...(from.language_code ? { languageCode: from.language_code } : {}),
      ...(payload ? { payload } : {}),
      preExistingMember: pre === "unknown" ? null : pre === "member",
    });
  } catch (err) {
    // Don't block the user: the Mini App still opens; attribution of this
    // /start is lost, which is logged for follow-up.
    app.log.error({ err, telegramId: from.id }, "forwarding /start to api failed");
  }

  await ctx.reply(
    "Привет! Тут можно забрать подарок от INTER.\n\n" + "Жми кнопку — откроется мини-приложение.",
    { reply_markup: new InlineKeyboard().webApp("Открыть подарки", WEBAPP_URL) },
  );
});

bot.catch(({ error, ctx }) => {
  app.log.error({ err: error, updateId: ctx.update.update_id }, "bot handler error");
  ctx.reply("Что-то пошло не так, попробуй ещё раз.").catch(() => undefined);
});

// ─── HTTP ────────────────────────────────────────────────────────────────────

app.get("/health", async () => ({ ok: true }));

// grammY verifies the X-Telegram-Bot-Api-Secret-Token header (set via
// setWebhook's secret_token) — the secret never appears in a URL or access log.
const handleWebhook = webhookCallback(bot, "fastify", { secretToken: BOT_WEBHOOK_SECRET });
app.post("/webhook", handleWebhook);

const sha256 = (s: string) => createHash("sha256").update(s).digest();
const secretHash = sha256(INTERNAL_SECRET);

app.post("/internal/check-subscription", async (req, reply) => {
  const given = req.headers[SECRET_HEADER];
  if (typeof given !== "string" || !timingSafeEqual(sha256(given), secretHash)) {
    return reply.code(401).send({ error: "unauthorized" });
  }
  const id = (req.body as { telegramId?: unknown } | null)?.telegramId;
  if (typeof id !== "string" || !/^\d{1,15}$/.test(id)) {
    return reply.code(400).send({ error: "bad_request" });
  }
  return { status: await memberStatus(Number(id)) };
});

const port = Number(process.env.BOT_PORT ?? 3002);
app.listen({ host: "0.0.0.0", port }).then(
  () => app.log.info(`bot up on :${port}`),
  (err) => {
    app.log.error(err);
    process.exit(1);
  },
);

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} env missing`);
  return v;
}
