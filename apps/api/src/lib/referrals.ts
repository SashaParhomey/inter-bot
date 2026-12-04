/**
 * Referral bookkeeping (ENGINEERING.md rules 8 & 9, TZ §3).
 *
 * - First entry binds ONE inviter forever; repeats, username changes and other
 *   links are ignored.
 * - Self-referral is rejected here (API layer), plus a 2-cycle guard (A->B
 *   while B->A already exists).
 * - A user who already did something (any ledger entry) is no longer "new":
 *   a referral link cannot be attached to them retroactively.
 */
import { prisma } from "db";
import type { ParsedStartParam } from "shared";
import { lockUser, type Tx } from "./balance.js";

export async function bindAttribution(userId: string, parsed: ParsedStartParam): Promise<void> {
  if (!parsed.placementToken && !parsed.referrerCode) return;

  await prisma.$transaction(async (tx) => {
    await lockUser(tx, userId); // serialize concurrent first visits of the same user
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });

    if (!user.sourcePlacementId && parsed.placementToken) {
      const placement = await tx.placement.findUnique({ where: { startToken: parsed.placementToken } });
      if (placement) {
        await tx.user.update({ where: { id: userId }, data: { sourcePlacementId: placement.id } });
      }
    }

    const code = parsed.referrerCode;
    if (!user.invitedById && code && code !== user.id) {
      const engaged = (await tx.balanceOp.count({ where: { userId } })) > 0;
      if (engaged) return;
      const referrer = await tx.user.findUnique({ where: { id: code } });
      if (!referrer || referrer.id === user.id || referrer.invitedById === user.id) return;
      await tx.user.update({ where: { id: userId }, data: { invitedById: referrer.id } });
      await tx.invitation.create({
        data: { inviterId: referrer.id, inviteeId: userId, status: "joined" },
      });
    }
  });
}

const RANK = { joined: 0, subscribed: 1, activated: 2 } as const;

/** Move an invitation forward (joined -> subscribed -> activated). Never backwards. */
export async function advanceInvitationTx(tx: Tx, inviteeId: string, to: "subscribed" | "activated"): Promise<void> {
  const inv = await tx.invitation.findUnique({ where: { inviteeId } });
  if (!inv || RANK[inv.status] >= RANK[to]) return;
  const now = new Date();
  await tx.invitation.update({
    where: { inviteeId },
    data: {
      status: to,
      subscribedAt: inv.subscribedAt ?? now,
      ...(to === "activated" ? { activatedAt: now } : {}),
    },
  });
}
