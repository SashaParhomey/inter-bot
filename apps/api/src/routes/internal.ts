/**
 * Service-to-service routes (bot -> api). Guarded by the shared secret, and
 * blocked at the public reverse proxy (see infra/caddy/Caddyfile) — they are
 * only reachable on the internal Docker network.
 *
 * POST /internal/bot/start
 *   The bot forwards /start. This is the TRUSTED source of "who is this and
 *   which link did they come from": the Mini App's initData only carries a
 *   signed start_param when opened via a t.me direct link, NOT when opened
 *   from a web_app keyboard button. Binding here makes attribution independent
 *   of how the Mini App is later opened.
 */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { prisma } from "db";
import { BotStartBody, parseStartParam } from "shared";
import { findOrCreateUser } from "../lib/users.js";
import { bindAttribution } from "../lib/referrals.js";

const route: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/internal/bot/start",
    {
      preHandler: app.requireBot,
      schema: {
        body: BotStartBody,
        response: { 200: z.object({ ok: z.literal(true) }) },
      },
    },
    async (req) => {
      const b = req.body;
      const user = await findOrCreateUser({
        telegramId: BigInt(b.telegramId),
        username: b.username,
        firstName: b.firstName,
        languageCode: b.languageCode,
      });

      // Was the user in the channel BEFORE their first /start? Recorded once;
      // `null` (Telegram could not tell) stays "unknown" (TZ §6).
      if (user.wasPreExistingMember === null && b.preExistingMember !== null && user.subscribedCheckedAt === null) {
        await prisma.user.update({ where: { id: user.id }, data: { wasPreExistingMember: b.preExistingMember } });
      }

      await bindAttribution(user.id, parseStartParam(b.payload));
      return { ok: true as const };
    },
  );
};

export default route;
