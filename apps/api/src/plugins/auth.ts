/**
 * Auth plugin: validates Telegram initData on every protected request.
 *
 * Mount with `app.register(authPlugin)` then add `preHandler: app.requireUser`
 * to routes that need it. The validated user is attached to `req.user`, the
 * signed payload to `req.initData`.
 *
 * NEVER read telegram_id from request body or query. It comes ONLY from the
 * signed initData that this plugin validates.
 *
 * `requireBot` guards the service-to-service routes (bot -> api) with a
 * shared secret. Those routes are never exposed through the public proxy.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { validateInitDataFromEnv, requireBotToken, InitDataError, type ValidatedInitData } from "telegram-auth";
import type { User } from "db";
import { ErrorCode, InitDataHeader, InternalSecretHeader } from "shared";
import { findOrCreateUser } from "../lib/users.js";

declare module "fastify" {
  interface FastifyRequest {
    user?: User;
    initData?: ValidatedInitData;
  }
  interface FastifyInstance {
    requireUser: (req: FastifyRequest) => Promise<void>;
    requireAdmin: (req: FastifyRequest) => Promise<void>;
    requireBot: (req: FastifyRequest) => Promise<void>;
  }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest();

const authPlugin: FastifyPluginAsync = async (app) => {
  requireBotToken(); // fail fast at startup
  const internalSecret = process.env.INTERNAL_SECRET;
  if (!internalSecret) throw new Error("INTERNAL_SECRET env missing");
  const internalSecretHash = sha256(internalSecret);
  const ttlSeconds = Number(process.env.INITDATA_TTL_SECONDS ?? 86400);

  app.decorate("requireUser", async (req: FastifyRequest) => {
    const raw = req.headers[InitDataHeader];
    if (typeof raw !== "string") {
      throw app.httpErrors.unauthorized(ErrorCode.Unauthorized);
    }
    let parsed: ValidatedInitData;
    try {
      parsed = validateInitDataFromEnv(raw, { ttlSeconds });
    } catch (err) {
      if (err instanceof InitDataError) {
        if (err.code === "expired") throw app.httpErrors.unauthorized(ErrorCode.ExpiredInitData);
        throw app.httpErrors.unauthorized(ErrorCode.BadInitData);
      }
      throw err;
    }

    // Lookup or create the user. Placement / referrer binding happens in
    // /auth/telegram and the bot's /start, not here.
    req.user = await findOrCreateUser({
      telegramId: parsed.telegramId,
      username: parsed.username,
      firstName: parsed.firstName,
      languageCode: parsed.languageCode,
    });
    req.initData = parsed;
  });

  // Role is read from the DB row on every request — never from the client.
  app.decorate("requireAdmin", async (req: FastifyRequest) => {
    await app.requireUser(req);
    const u = req.user!;
    if (u.role !== "owner" && u.role !== "moderator") {
      throw app.httpErrors.forbidden(ErrorCode.Forbidden);
    }
  });

  app.decorate("requireBot", async (req: FastifyRequest) => {
    const given = req.headers[InternalSecretHeader];
    // Hash both sides so the comparison is constant-time regardless of length.
    if (typeof given !== "string" || !timingSafeEqual(sha256(given), internalSecretHash)) {
      throw app.httpErrors.unauthorized(ErrorCode.Unauthorized);
    }
  });
};

export default fp(authPlugin, { name: "auth" });
