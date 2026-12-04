/**
 * POST /subscription/check
 *
 * Asks the bot (Bot API getChatMember) whether the user is in the channel,
 * caches the answer, advances the invitation (joined -> subscribed) and
 * grants the one-time "subscribe" bonus. Safe to call repeatedly:
 * a Telegram failure leaves progress untouched and can simply be retried
 * (TZ §3, §8).
 */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "db";
import { ErrorCode, SubscriptionCheckResponse, envelope } from "shared";
import { checkSubscription } from "../lib/bot-client.js";
import { lockUser } from "../lib/balance.js";
import { advanceInvitationTx } from "../lib/referrals.js";
import { grantTaskTx } from "../lib/tasks.js";

const route: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/subscription/check",
    {
      preHandler: [
        app.requireUser,
        app.rateLimit({ max: 20, timeWindow: "1 minute", keyGenerator: (req) => `sub:${req.user!.id}` }),
      ],
      schema: { response: { 200: envelope(SubscriptionCheckResponse) } },
    },
    async (req) => {
      const user = req.user!;

      const status = await checkSubscription(user.telegramId);
      if (status === "unknown") throw app.httpErrors.serviceUnavailable(ErrorCode.SubscriptionCheckFailed);
      const isMember = status === "member";

      const out = await prisma.$transaction(async (tx) => {
        await lockUser(tx, user.id);
        const fresh = await tx.user.update({
          where: { id: user.id },
          data: { isSubscribed: isMember, subscribedCheckedAt: new Date() },
          include: { sourcePlacement: { select: { campaignId: true } } },
        });

        let bonusPoints = 0;
        if (isMember) {
          await advanceInvitationTx(tx, user.id, "subscribed");

          const campaignId = fresh.sourcePlacement?.campaignId ?? null;
          const tasks = await tx.taskVersion.findMany({
            where: {
              kind: "subscribe_channel",
              isActive: true,
              OR: [{ campaignId: null }, ...(campaignId ? [{ campaignId }] : [])],
            },
          });
          for (const task of tasks) {
            const g = await grantTaskTx(tx, {
              userId: user.id,
              task,
              idempotencyKey: `subscribe:${user.id}:${task.taskKey}`,
              reason: "task_bonus",
            });
            if (g.granted) bonusPoints += g.bonusPoints;
          }
        }

        const balance = await tx.user.findUniqueOrThrow({ where: { id: user.id }, select: { balance: true } });
        return { bonusPoints, newBalance: balance.balance };
      });

      return { ok: true as const, data: { isSubscribed: isMember, ...out } };
    },
  );
};

export default route;
