/**
 * Seed data for the MVP scenario from TZ §7, task 1:
 * "Мишка за трёх активных друзей".
 *
 * Idempotent — safe to run multiple times. Only creates if not present.
 */
import { PrismaClient, GiftKind, CampaignKind, TaskKind, UserRole } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("seeding…");

  // 1. Owners from env (comma-separated Telegram ids)
  const ownerIds = (process.env.OWNER_TELEGRAM_IDS ?? "")
    .split(",").map(s => s.trim()).filter(Boolean).map(BigInt);
  for (const tgId of ownerIds) {
    await prisma.user.upsert({
      where: { telegramId: tgId },
      create: { telegramId: tgId, role: UserRole.owner },
      update: { role: UserRole.owner },
    });
    console.log(`  owner tg ${tgId}`);
  }

  // 2. The bear — a collectible gift with a small supply
  const bear = await prisma.giftInstance.upsert({
    where: { id: "seed-bear" },
    create: {
      id: "seed-bear",
      kind: GiftKind.collectible,
      title: "Мишка INTER",
      imageUrl: "/assets/bear.png",
      total: 5,
      remaining: 5,
      perUserLimit: 1,
    },
    update: {},
  });

  // 3. Campaign tying bear to "3 active friends" condition
  const campaign = await prisma.campaign.upsert({
    where: { id: "seed-bear-campaign" },
    create: {
      id: "seed-bear-campaign",
      title: "Мишка за 3 друзей",
      description: "Пригласи 3 друзей. Каждый должен подписаться и открыть бесплатный кейс.",
      kind: CampaignKind.direct,
      giftId: bear.id,
    },
    update: {},
  });

  // 4. Three task versions: subscribe + 3 milestone tasks (1st, 2nd, 3rd active friend)
  const tasks = [
    {
      id: "seed-task-subscribe",
      taskKey: "subscribe_channel",
      kind: TaskKind.subscribe_channel,
      label: "Подписаться на @HouseIntera",
      rewardPoints: 50,
      config: { channelEnv: "TG_CHANNEL_ID" },
    },
    {
      id: "seed-task-friend-1",
      taskKey: "invite_active_friend_1",
      kind: TaskKind.invite_active_friend,
      label: "1 активный друг",
      rewardPoints: 100,
      config: { threshold: 1 },
    },
    {
      id: "seed-task-friend-2",
      taskKey: "invite_active_friend_2",
      kind: TaskKind.invite_active_friend,
      label: "2 активных друга",
      rewardPoints: 100,
      config: { threshold: 2 },
    },
    {
      id: "seed-task-friend-3",
      taskKey: "invite_active_friend_3",
      kind: TaskKind.invite_active_friend,
      label: "3 активных друга",
      rewardPoints: 100,
      config: { threshold: 3 },
    },
  ] as const;

  for (const t of tasks) {
    await prisma.taskVersion.upsert({
      where: { id: t.id },
      create: { ...t, campaignId: campaign.id },
      update: {},
    });
  }

  // 5. One test placement with a known start token
  await prisma.placement.upsert({
    where: { id: "seed-placement-default" },
    create: {
      id: "seed-placement-default",
      startToken: "test",
      label: "Default test ad",
      campaignId: campaign.id,
    },
    update: {},
  });

  console.log("seeded. test deep link: t.me/<bot>?start=test");
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
