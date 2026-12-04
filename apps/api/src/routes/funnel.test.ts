/**
 * End-to-end tests of the pilot funnel (TZ §7 task 1, §8 acceptance cases),
 * driven through the real HTTP layer with signed initData.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { prisma } from "db";
import { InitDataHeader } from "shared";
import { processMilestones } from "../lib/milestones.js";

// The real implementation talks to the bot process; tests script its answer.
const botAnswer = vi.hoisted(() => ({ status: "member" as "member" | "not_member" | "unknown" }));
vi.mock("../lib/bot-client.js", () => ({ checkSubscription: async () => botAnswer.status }));

import { buildApp } from "../app.js";
import { asUser, botStart, friendActivates, resetDb, seedBear, signInitData, userByTg } from "../test/helpers.js";

let app: FastifyInstance;
beforeAll(async () => { app = await buildApp(); });
afterAll(async () => { await app.close(); await prisma.$disconnect(); });
beforeEach(async () => { await resetDb(); botAnswer.status = "member"; });

const INVITER = 1001;

async function setupInviter() {
  await botStart(app, INVITER, "pl_test");
  return userByTg(INVITER);
}

describe("auth (every request goes through initData validation)", () => {
  it("rejects a request without initData", async () => {
    const res = await app.inject({ method: "POST", url: "/auth/telegram" });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ ok: false, error: { code: "unauthorized", message: "unauthorized" } });
  });

  it("rejects initData signed with another token", async () => {
    const res = await app.inject({
      method: "POST", url: "/auth/telegram",
      headers: { [InitDataHeader]: signInitData(1, { token: "999:other" }) },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("bad_init_data");
  });

  it("rejects initData older than 24h", async () => {
    const res = await app.inject({
      method: "POST", url: "/auth/telegram",
      headers: { [InitDataHeader]: signInitData(1, { authDate: Math.floor(Date.now() / 1000) - 90_000 }) },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe("expired_init_data");
  });

  it("takes identity from the signed payload only, ignoring any id in the body", async () => {
    await seedBear();
    const victim = await setupInviter();
    const res = await app.inject({
      method: "POST", url: "/auth/telegram",
      headers: { [InitDataHeader]: signInitData(2002) },
      payload: { telegramId: INVITER, userId: victim.id },
    });
    expect(res.json().data.user.telegramId).toBe("2002");
  });

  it("returns the campaign the user arrived under via the bot's /start", async () => {
    await seedBear();
    await setupInviter();
    const res = await asUser(app, INVITER).post("/auth/telegram");
    expect(res.json().data.campaign.title).toBe("Мишка за 3 друзей");
  });

  it("keeps the balance when the username changes", async () => {
    await seedBear();
    await prisma.user.create({ data: { telegramId: 77n, username: "old", balance: 123 } });
    const res = await app.inject({
      method: "POST", url: "/auth/telegram",
      headers: { [InitDataHeader]: signInitData(77, { username: "new" }) },
    });
    expect(res.json().data.user.balance).toBe(123);
    expect((await userByTg(77)).username).toBe("new");
  });
});

describe("internal bot routes", () => {
  it("require the shared secret", async () => {
    const res = await app.inject({
      method: "POST", url: "/internal/bot/start",
      payload: { telegramId: "5", preExistingMember: null },
    });
    expect(res.statusCode).toBe(401);
  });

  it("validate their body with the shared Zod schema", async () => {
    const res = await app.inject({
      method: "POST", url: "/internal/bot/start",
      headers: { "x-internal-secret": process.env.INTERNAL_SECRET! },
      payload: { telegramId: "not-a-number", preExistingMember: null },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe("validation_failed");
  });

  it("record whether the user was already a channel member, once", async () => {
    await botStart(app, 50, undefined, true);
    await botStart(app, 50, undefined, false);
    expect((await userByTg(50)).wasPreExistingMember).toBe(true);
    await botStart(app, 51, undefined, null);
    expect((await userByTg(51)).wasPreExistingMember).toBeNull();
  });
});

describe("referral binding (ENGINEERING.md rules 8 & 9)", () => {
  it("binds the first inviter forever", async () => {
    await seedBear();
    const a = await setupInviter();
    await botStart(app, 1002, "pl_test");
    const b = await userByTg(1002);

    await botStart(app, 3000, `pl_test_ref_${a.id}`);
    await botStart(app, 3000, `pl_test_ref_${b.id}`); // later /start with another link
    await botStart(app, 3000);

    expect((await userByTg(3000)).invitedById).toBe(a.id);
    expect(await prisma.invitation.count({ where: { inviteeId: (await userByTg(3000)).id } })).toBe(1);
  });

  it("rejects self-referral", async () => {
    await botStart(app, 4000);
    const me = await userByTg(4000);
    await botStart(app, 4000, `ref_${me.id}`);
    expect((await userByTg(4000)).invitedById).toBeNull();
    expect(await prisma.invitation.count()).toBe(0);
  });

  it("rejects a mutual A<->B loop", async () => {
    const a = await setupInviter();
    await botStart(app, 1002, `ref_${a.id}`);
    const b = await userByTg(1002);
    await botStart(app, INVITER, `ref_${b.id}`);
    expect((await userByTg(INVITER)).invitedById).toBeNull();
  });

  it("does not attach a referrer to a user who already earned something", async () => {
    const a = await setupInviter();
    await botStart(app, 1002);
    await prisma.user.update({ where: { telegramId: 1002n }, data: { isSubscribed: true } });
    await asUser(app, 1002).post("/case/open");
    await botStart(app, 1002, `ref_${a.id}`);
    expect((await userByTg(1002)).invitedById).toBeNull();
  });

  it("ignores unknown referrer ids", async () => {
    await botStart(app, 4100, "ref_doesnotexist");
    expect((await userByTg(4100)).invitedById).toBeNull();
  });
});

describe("subscription check", () => {
  it("grants the subscribe bonus exactly once and advances the invitation", async () => {
    await seedBear();
    const a = await setupInviter();
    await botStart(app, 1002, `pl_test_ref_${a.id}`);

    const first = await asUser(app, 1002).post("/subscription/check");
    const second = await asUser(app, 1002).post("/subscription/check");

    expect(first.json().data).toMatchObject({ isSubscribed: true, bonusPoints: 50, newBalance: 50 });
    expect(second.json().data).toMatchObject({ isSubscribed: true, bonusPoints: 0, newBalance: 50 });
    const inv = await prisma.invitation.findUniqueOrThrow({ where: { inviteeId: (await userByTg(1002)).id } });
    expect(inv.status).toBe("subscribed");
    expect(inv.subscribedAt).not.toBeNull();
  });

  it("a Telegram error changes nothing and can simply be retried", async () => {
    await seedBear();
    await setupInviter();
    botAnswer.status = "unknown";
    const failed = await asUser(app, INVITER).post("/subscription/check");
    expect(failed.statusCode).toBe(503);
    expect(failed.json().error.code).toBe("subscription_check_failed");
    expect((await userByTg(INVITER)).isSubscribed).toBe(false);

    botAnswer.status = "member";
    const ok = await asUser(app, INVITER).post("/subscription/check");
    expect(ok.json().data.bonusPoints).toBe(50);
  });

  it("works for a user without a username", async () => {
    await seedBear();
    const res = await asUser(app, 9090).post("/subscription/check"); // signInitData adds no username by default
    expect(res.statusCode).toBe(200);
    expect((await userByTg(9090)).username).toBeNull();
  });
});

describe("starter case", () => {
  it("requires a subscription", async () => {
    await seedBear();
    await setupInviter();
    const res = await asUser(app, INVITER).post("/case/open");
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe("subscription_required");
  });

  it("double tap / parallel submit: one credit, and every response shows the SAME prize", async () => {
    await seedBear();
    await setupInviter();
    await prisma.user.update({ where: { telegramId: BigInt(INVITER) }, data: { isSubscribed: true } });

    const responses = await Promise.all(Array.from({ length: 6 }, () => asUser(app, INVITER).post("/case/open")));
    const bodies = responses.map((r) => r.json().data);

    expect(responses.every((r) => r.statusCode === 200)).toBe(true);
    expect(new Set(bodies.map((b) => b.prize.amount)).size).toBe(1);
    expect(new Set(bodies.map((b) => b.roundId)).size).toBe(1);
    const credited = bodies[0].prize.amount;
    expect((await userByTg(INVITER)).balance).toBe(credited);
    expect(await prisma.balanceOp.count({ where: { reason: "starter_case" } })).toBe(1);
  });

  it("a later retry (reconnect) returns the original prize, not a new draw", async () => {
    await seedBear();
    await setupInviter();
    await prisma.user.update({ where: { telegramId: BigInt(INVITER) }, data: { isSubscribed: true } });
    const first = (await asUser(app, INVITER).post("/case/open")).json().data;
    for (let i = 0; i < 5; i++) {
      const again = (await asUser(app, INVITER).post("/case/open")).json().data;
      expect(again.prize.amount).toBe(first.prize.amount);
      expect(again.newBalance).toBe(first.newBalance);
    }
  });
});

describe("pilot scenario: Мишка за 3 друзей", () => {
  it("3 activated friends => exactly one request with all three friends and their times", async () => {
    const { gift } = await seedBear({ stock: 5 });
    const inviter = await setupInviter();

    for (const tg of [2001, 2002, 2003]) await friendActivates(app, inviter.id, tg);

    const requests = await prisma.request.findMany();
    expect(requests).toHaveLength(1);
    const req = requests[0]!;
    expect(req.userId).toBe(inviter.id);
    expect(req.status).toBe("pending");
    const basis = req.basis as { friends: Array<{ telegramId: string; activatedAt: string }>; threshold: number };
    expect(basis.threshold).toBe(3);
    expect(basis.friends.map((f) => f.telegramId).sort()).toEqual(["2001", "2002", "2003"]);
    expect(basis.friends.every((f) => !Number.isNaN(Date.parse(f.activatedAt)))).toBe(true);

    expect((await prisma.giftInstance.findUniqueOrThrow({ where: { id: gift.id } })).remaining).toBe(4);
    expect((await userByTg(INVITER)).balance).toBe(300); // 3 ladder steps × 100
  });

  it("2 friends => '2 of 3': bonuses so far, no request", async () => {
    await seedBear();
    const inviter = await setupInviter();
    for (const tg of [2001, 2002]) await friendActivates(app, inviter.id, tg);

    expect(await prisma.request.count()).toBe(0);
    expect((await userByTg(INVITER)).balance).toBe(200);
    expect(await prisma.invitation.count({ where: { inviterId: inviter.id, status: "activated" } })).toBe(2);
  });

  it("a friend who only joined or only subscribed does not count", async () => {
    await seedBear();
    const inviter = await setupInviter();
    await botStart(app, 2001, `pl_test_ref_${inviter.id}`);
    await botStart(app, 2002, `pl_test_ref_${inviter.id}`);
    await asUser(app, 2002).post("/subscription/check");

    expect(await prisma.invitation.count({ where: { inviterId: inviter.id, status: "activated" } })).toBe(0);
    expect(await prisma.request.count()).toBe(0);
    expect((await userByTg(INVITER)).balance).toBe(0);
  });

  it("re-running milestones and replaying case opens never duplicates bonuses or requests", async () => {
    const { gift } = await seedBear({ stock: 5 });
    const inviter = await setupInviter();
    for (const tg of [2001, 2002, 2003]) await friendActivates(app, inviter.id, tg);

    const log = { info: () => undefined, warn: () => undefined };
    await Promise.all([1, 2, 3, 4].map(() => processMilestones(inviter.id, log)));
    for (const tg of [2001, 2002, 2003]) await asUser(app, tg).post("/case/open");

    expect(await prisma.request.count()).toBe(1);
    expect(await prisma.completion.count({ where: { userId: inviter.id } })).toBe(3);
    expect((await userByTg(INVITER)).balance).toBe(300);
    expect((await prisma.giftInstance.findUniqueOrThrow({ where: { id: gift.id } })).remaining).toBe(4);
  });

  it("out of stock: no request is created and the inviter keeps every point earned", async () => {
    const { gift } = await seedBear({ stock: 0 });
    const inviter = await setupInviter();
    for (const tg of [2001, 2002, 2003]) await friendActivates(app, inviter.id, tg);

    expect(await prisma.request.count()).toBe(0);
    expect((await prisma.giftInstance.findUniqueOrThrow({ where: { id: gift.id } })).remaining).toBe(0);
    expect((await userByTg(INVITER)).balance).toBe(300);
  });

  it("two inviters racing for the last bear: one request, one 'out of stock'", async () => {
    const { gift } = await seedBear({ stock: 1 });
    const a = await setupInviter();
    await botStart(app, 1002, "pl_test");
    const b = await userByTg(1002);

    for (const tg of [2001, 2002]) {
      await friendActivates(app, a.id, tg);
      await friendActivates(app, b.id, tg + 100);
    }
    // the third friends activate simultaneously
    await Promise.all([friendActivates(app, a.id, 2003), friendActivates(app, b.id, 2103)]);

    expect(await prisma.request.count()).toBe(1);
    expect((await prisma.giftInstance.findUniqueOrThrow({ where: { id: gift.id } })).remaining).toBe(0);
    // the loser still has all their points
    expect((await userByTg(INVITER)).balance).toBe(300);
    expect((await userByTg(1002)).balance).toBe(300);
  });

  it("editing a task creates a new version that cannot be earned a second time", async () => {
    await seedBear();
    const inviter = await setupInviter();
    await friendActivates(app, inviter.id, 2001);
    expect((await userByTg(INVITER)).balance).toBe(100);

    // Admin edits the "1 friend" rule: v1 is retired, v2 (same taskKey) takes over.
    const v1 = await prisma.taskVersion.findFirstOrThrow({ where: { taskKey: "invite_active_friend_1" } });
    await prisma.taskVersion.update({ where: { id: v1.id }, data: { isActive: false } });
    await prisma.taskVersion.create({
      data: {
        taskKey: v1.taskKey, version: 2, kind: v1.kind, label: v1.label, rewardPoints: 500,
        config: v1.config as object, campaignId: v1.campaignId,
      },
    });
    await friendActivates(app, inviter.id, 2002);

    // Friend #2 earns step 2 only; step 1 is not paid again under v2.
    expect((await userByTg(INVITER)).balance).toBe(200);
    const done = await prisma.completion.findFirstOrThrow({ where: { userId: inviter.id, taskKey: "invite_active_friend_1" } });
    expect(done.taskVersionId).toBe(v1.id); // history keeps the version it was granted under
    expect((done.ruleSnapshot as { version: number }).version).toBe(1);
  });
});
