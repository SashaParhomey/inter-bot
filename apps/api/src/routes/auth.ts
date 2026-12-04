/**
 * POST /auth/telegram
 *
 * Called by the Mini App on load. Returns the user + the campaign they
 * arrived under. Placement and referrer are bound once, on the first visit
 * (TZ: "Первый вход закрепляет одного пригласившего"); later calls never
 * overwrite them. Normally the bot's /start already did the binding (see
 * routes/internal.ts); here we also honour the SIGNED start_param for users
 * who open the Mini App through a direct link.
 */
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { prisma } from "db";
import { AuthResponse, envelope, parseStartParam } from "shared";
import { bindAttribution } from "../lib/referrals.js";
import { processMilestones } from "../lib/milestones.js";

const route: FastifyPluginAsyncZod = async (app) => {
  app.post(
    "/auth/telegram",
    {
      preHandler: app.requireUser,
      schema: { response: { 200: envelope(AuthResponse) } },
    },
    async (req) => {
      // start_param comes from the SIGNED initData, never from the body.
      const parsed = parseStartParam(req.initData!.startParam);
      await bindAttribution(req.user!.id, parsed);

      // Heal: if this user has friends who activated while a milestone grant
      // was interrupted, finish it now. Idempotent; failure must not block login.
      try {
        await processMilestones(req.user!.id, req.log);
      } catch (err) {
        req.log.error({ err }, "milestone heal failed");
      }

      const user = await prisma.user.findUniqueOrThrow({
        where: { id: req.user!.id },
        include: { sourcePlacement: { include: { campaign: { include: { gift: true } } } } },
      });

      // The campaign of the link in THIS open wins; otherwise the one the user first arrived under.
      let campaign = user.sourcePlacement?.campaign ?? null;
      if (parsed.placementToken) {
        const p = await prisma.placement.findUnique({
          where: { startToken: parsed.placementToken },
          include: { campaign: { include: { gift: true } } },
        });
        if (p) campaign = p.campaign;
      }

      return {
        ok: true as const,
        data: {
          user: {
            id: user.id,
            telegramId: user.telegramId.toString(),
            username: user.username,
            firstName: user.firstName,
            balance: user.balance,
            role: user.role,
            isSubscribed: user.isSubscribed,
          },
          campaign: campaign
            ? {
                id: campaign.id,
                title: campaign.title,
                description: campaign.description,
                kind: campaign.kind,
                gift: {
                  id: campaign.gift.id,
                  title: campaign.gift.title,
                  imageUrl: campaign.gift.imageUrl,
                  remaining: campaign.gift.remaining,
                },
              }
            : null,
        },
      };
    },
  );
};

export default route;
