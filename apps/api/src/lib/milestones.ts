/**
 * "Active friend" milestones (TZ §3).
 *
 * When an invitee opens the starter case, the inviter's invitation becomes
 * `activated`. Then every configured ladder step ("1/2/3 active friends") the
 * inviter has reached is granted once. The LAST step of a `direct` campaign
 * also creates the gift request.
 *
 * Each step is ONE transaction: completion + points + (last step) request.
 * A crash can't leave a completion without its bonus. The function is
 * idempotent and cheap, so it is safe to re-run (case replay, app open) to
 * heal anything interrupted before the transaction started.
 */
import { prisma, type Campaign, type TaskVersion } from "db";
import { createGiftRequestTx } from "./balance.js";
import { grantTaskTx } from "./tasks.js";

type Logger = { info: (o: object, m?: string) => void; warn: (o: object, m?: string) => void };

export function thresholdOf(task: Pick<TaskVersion, "config">): number | null {
  const t = (task.config as { threshold?: unknown } | null)?.threshold;
  return typeof t === "number" && Number.isInteger(t) && t > 0 ? t : null;
}

function campaignOpen(c: Campaign, now = new Date()): boolean {
  return c.isActive && (!c.startsAt || c.startsAt <= now) && (!c.endsAt || c.endsAt >= now);
}

type Step = { task: TaskVersion & { campaign: Campaign | null }; threshold: number };

export async function processMilestones(inviterId: string, log: Logger): Promise<void> {
  const activeFriends = await prisma.invitation.count({ where: { inviterId, status: "activated" } });
  if (activeFriends === 0) return;

  const inviter = await prisma.user.findUnique({
    where: { id: inviterId },
    select: { sourcePlacement: { select: { campaignId: true } } },
  });
  if (!inviter) return;

  // Only ladders of the inviter's own campaign (or global ones) apply to them.
  const campaignId = inviter.sourcePlacement?.campaignId ?? null;
  const found = await prisma.taskVersion.findMany({
    where: {
      kind: "invite_active_friend",
      isActive: true,
      OR: [{ campaignId: null }, ...(campaignId ? [{ campaignId }] : [])],
    },
    include: { campaign: true },
  });

  const steps: Step[] = [];
  for (const task of found) {
    const threshold = thresholdOf(task);
    if (threshold !== null) steps.push({ task, threshold });
  }
  steps.sort((a, b) => a.threshold - b.threshold);

  // The last step of each campaign's ladder is the one that unlocks the gift.
  const lastStep = new Map<string, number>();
  for (const { task, threshold } of steps) {
    if (task.campaignId) lastStep.set(task.campaignId, Math.max(lastStep.get(task.campaignId) ?? 0, threshold));
  }

  for (const { task, threshold } of steps) {
    if (activeFriends < threshold) continue;

    await prisma.$transaction(async (tx) => {
      const grant = await grantTaskTx(tx, {
        userId: inviterId,
        task,
        idempotencyKey: `milestone:${inviterId}:${task.taskKey}`,
        reason: "referral_milestone",
        context: { threshold },
      });
      if (!grant.granted) return;

      const campaign = task.campaign;
      if (!campaign || lastStep.get(campaign.id) !== threshold || campaign.kind !== "direct") return;
      if (!campaignOpen(campaign)) {
        log.warn({ inviterId, campaignId: campaign.id }, "campaign closed, request not created");
        return;
      }

      const friends = await tx.invitation.findMany({
        where: { inviterId, status: "activated" },
        orderBy: { activatedAt: "asc" },
        take: threshold,
        include: { invitee: { select: { telegramId: true } } },
      });
      const result = await createGiftRequestTx(tx, {
        userId: inviterId,
        campaignId: campaign.id,
        giftId: campaign.giftId,
        idempotencyKey: `request:${inviterId}:${campaign.id}`,
        // TZ §3/§6: the card must show every friend and when they qualified.
        basis: {
          kind: "direct_milestone",
          taskKey: task.taskKey,
          taskVersionId: task.id,
          completionId: grant.completion.id,
          threshold,
          friends: friends.map((f) => ({
            userId: f.inviteeId,
            telegramId: f.invitee.telegramId.toString(),
            joinedAt: f.joinedAt.toISOString(),
            subscribedAt: f.subscribedAt?.toISOString() ?? null,
            activatedAt: f.activatedAt?.toISOString() ?? null,
          })),
        },
      });
      log.info({ inviterId, campaignId: campaign.id, result: result.status }, "direct request");
    });
  }
}
