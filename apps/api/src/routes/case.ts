/**
 * POST /case/open — the starter case.
 *
 * Preconditions:
 *   - user is subscribed to the channel (cached flag, set by /subscription/check)
 *   - one-shot per user, enforced by the idempotency key `starter_case:<userId>`
 *
 * TZ §5: "Сервер фиксирует результат до анимации, одна попытка — один ID".
 * The prize is whatever the LEDGER says: on a replay (double tap, reconnect)
 * the response is rebuilt from the original BalanceOp, so the client always
 * sees what was actually credited.
 */
import { randomInt } from "node:crypto";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "db";
import { OpenCaseResponse, POINTS, ErrorCode, envelope } from "shared";
import { applyBalanceTx } from "../lib/balance.js";
import { advanceInvitationTx } from "../lib/referrals.js";
import { processMilestones } from "../lib/milestones.js";

const route: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/case/open",
    {
      // Per-USER limit, applied after initData is validated (many real users share one mobile-NAT IP).
      preHandler: [
        app.requireUser,
        app.rateLimit({ max: 10, timeWindow: "1 minute", keyGenerator: (req) => `case:${req.user!.id}` }),
      ],
      schema: { response: { 200: envelope(OpenCaseResponse) } },
    },
    async (req) => {
      const user = req.user!;
      if (!user.isSubscribed) throw app.httpErrors.forbidden(ErrorCode.SubscriptionRequired);

      // Pilot: points only (TZ §2). CSPRNG, not Math.random — this is a prize draw.
      const drawn = randomInt(POINTS.STARTER_CASE_MIN, POINTS.STARTER_CASE_MAX + 1);

      // Credit + "friend activated" commit together.
      const result = await prisma.$transaction(async (tx) => {
        const r = await applyBalanceTx(tx, {
          userId: user.id,
          delta: drawn,
          reason: "starter_case",
          idempotencyKey: `starter_case:${user.id}`,
          context: { prize: "points" },
        });
        if (r.status === "insufficient") throw new Error("impossible: credit rejected");
        await advanceInvitationTx(tx, user.id, "activated");
        return r;
      });

      // Runs on replays too, so an interrupted grant gets finished. A failure
      // here must not turn a successful open into an error: it self-heals on
      // the next case replay or the inviter's next app open.
      if (user.invitedById) {
        try {
          await processMilestones(user.invitedById, req.log);
        } catch (err) {
          req.log.error({ err, inviterId: user.invitedById }, "milestone processing failed");
        }
      }

      return {
        ok: true as const,
        data: {
          roundId: result.op.id,
          // On replay `drawn` is discarded: report what the ledger actually holds.
          prize: { kind: "points" as const, amount: result.op.delta },
          newBalance: result.newBalance,
        },
      };
    },
  );
};

export default route;
