import { createHmac } from "node:crypto";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { prisma } from "db";
import { InitDataHeader, InternalSecretHeader } from "shared";

/** Build a correctly signed Telegram initData string for the test bot token. */
export function signInitData(
  telegramId: number,
  opts: { username?: string; authDate?: number; startParam?: string; token?: string } = {},
): string {
  const payload: Record<string, string> = {
    user: JSON.stringify({ id: telegramId, first_name: `U${telegramId}`, ...(opts.username ? { username: opts.username } : {}) }),
    auth_date: String(opts.authDate ?? Math.floor(Date.now() / 1000)),
    query_id: `q${telegramId}`,
  };
  if (opts.startParam) payload.start_param = opts.startParam;

  const check = Object.entries(payload)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(opts.token ?? process.env.BOT_TOKEN!).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  const qs = new URLSearchParams(payload);
  qs.set("hash", hash);
  return qs.toString();
}

export function asUser(app: FastifyInstance, telegramId: number) {
  const headers = { [InitDataHeader]: signInitData(telegramId) };
  return {
    post: (url: string, payload?: object): Promise<LightMyRequestResponse> => app.inject({ method: "POST", url, headers, ...(payload ? { payload } : {}) }),
  };
}

/** What the bot does on /start. */
export function botStart(
  app: FastifyInstance,
  telegramId: number,
  payload?: string,
  preExistingMember: boolean | null = false,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: "POST",
    url: "/internal/bot/start",
    headers: { [InternalSecretHeader]: process.env.INTERNAL_SECRET! },
    payload: { telegramId: String(telegramId), ...(payload ? { payload } : {}), preExistingMember },
  });
}

export async function resetDb() {
  const rows = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  const list = rows.map((r) => `"${r.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

/** The pilot scenario from TZ §7: "Мишка за 3 друзей". */
export async function seedBear(opts: { stock?: number; subscribeBonus?: number } = {}) {
  const stock = opts.stock ?? 5;
  const gift = await prisma.giftInstance.create({
    data: { kind: "collectible", title: "Мишка", total: Math.max(stock, 1), remaining: stock, perUserLimit: 1 },
  });
  const campaign = await prisma.campaign.create({
    data: { title: "Мишка за 3 друзей", kind: "direct", giftId: gift.id },
  });
  await prisma.taskVersion.create({
    data: {
      taskKey: "subscribe_channel", kind: "subscribe_channel", label: "sub",
      rewardPoints: opts.subscribeBonus ?? 50, config: {}, campaignId: campaign.id,
    },
  });
  for (const n of [1, 2, 3]) {
    await prisma.taskVersion.create({
      data: {
        taskKey: `invite_active_friend_${n}`, kind: "invite_active_friend", label: `${n} friends`,
        rewardPoints: 100, config: { threshold: n }, campaignId: campaign.id,
      },
    });
  }
  await prisma.placement.create({ data: { startToken: "test", label: "test", campaignId: campaign.id } });
  return { gift, campaign };
}

export async function userByTg(telegramId: number) {
  return prisma.user.findUniqueOrThrow({ where: { telegramId: BigInt(telegramId) } });
}

/** Friend arrives through `inviterId`'s link, is subscribed, and opens the starter case. */
export async function friendActivates(
  app: FastifyInstance,
  inviterId: string,
  friendTg: number,
): Promise<LightMyRequestResponse> {
  await botStart(app, friendTg, `pl_test_ref_${inviterId}`);
  await prisma.user.update({ where: { telegramId: BigInt(friendTg) }, data: { isSubscribed: true } });
  const res = await asUser(app, friendTg).post("/case/open");
  if (res.statusCode !== 200) throw new Error(`case/open failed for ${friendTg}: ${res.body}`);
  return res;
}
