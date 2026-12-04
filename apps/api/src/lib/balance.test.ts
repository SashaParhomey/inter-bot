import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "db";
import { applyBalance, createGiftRequestTx, IdempotencyConflictError } from "./balance.js";
import { resetDb } from "../test/helpers.js";

async function mkUser(balance = 0) {
  return prisma.user.create({ data: { telegramId: BigInt(Math.floor(Math.random() * 1e12)), balance } });
}
async function mkCampaign(stock: number, perUserLimit = 1) {
  const gift = await prisma.giftInstance.create({
    data: { kind: "collectible", title: "g", total: Math.max(stock, 1), remaining: stock, perUserLimit },
  });
  const campaign = await prisma.campaign.create({ data: { title: "c", kind: "direct", giftId: gift.id } });
  return { gift, campaign };
}

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe("applyBalance", () => {
  it("credits once and replays the original result for the same key", async () => {
    const u = await mkUser();
    const input = { userId: u.id, delta: 40, reason: "task_bonus", idempotencyKey: "k1", context: {} } as const;

    const a = await applyBalance(input);
    const b = await applyBalance(input);

    expect(a.status).toBe("applied");
    expect(b.status).toBe("replayed");
    expect(await prisma.balanceOp.count()).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).balance).toBe(40);
  });

  it("collapses parallel duplicates of the same key into one operation", async () => {
    const u = await mkUser();
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        applyBalance({ userId: u.id, delta: 25, reason: "starter_case", idempotencyKey: "same", context: {} }),
      ),
    );
    expect(results.filter((r) => r.status === "applied")).toHaveLength(1);
    expect(results.filter((r) => r.status === "replayed")).toHaveLength(7);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).balance).toBe(25);
  });

  it("rejects a debit larger than the balance and leaves it untouched", async () => {
    const u = await mkUser(10);
    const r = await applyBalance({ userId: u.id, delta: -11, reason: "shop_purchase", idempotencyKey: "d1", context: {} });
    expect(r).toEqual({ status: "insufficient", currentBalance: 10 });
    expect(await prisma.balanceOp.count()).toBe(0);
  });

  it("cannot double-spend: parallel debits never take the balance below zero", async () => {
    const u = await mkUser(100);
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        applyBalance({ userId: u.id, delta: -30, reason: "shop_purchase", idempotencyKey: `spend:${i}`, context: {} }),
      ),
    );
    expect(results.filter((r) => r.status === "applied")).toHaveLength(3);
    expect(results.filter((r) => r.status === "insufficient")).toHaveLength(7);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.balance).toBe(10);
    const ops = await prisma.balanceOp.findMany({ where: { userId: u.id } });
    expect(ops.reduce((s, o) => s + o.delta, 0)).toBe(-90); // ledger matches balance
  });

  it("a racing request with a different amount gets the ORIGINAL op back (random prizes)", async () => {
    const u = await mkUser();
    const results = await Promise.all(
      [10, 20, 30, 40].map((delta) =>
        applyBalance({ userId: u.id, delta, reason: "starter_case", idempotencyKey: "draw", context: {} }),
      ),
    );
    const applied = results.find((r) => r.status === "applied")!;
    expect(results.filter((r) => r.status === "applied")).toHaveLength(1);
    for (const r of results) if (r.status !== "insufficient") expect(r.op.delta).toBe(applied.status === "applied" ? applied.op.delta : -1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).balance).toBe(applied.status === "applied" ? applied.op.delta : -1);
  });

  it("treats a key reused for a different user or reason as a bug, not a replay", async () => {
    const a = await mkUser();
    const b = await mkUser();
    await applyBalance({ userId: a.id, delta: 5, reason: "task_bonus", idempotencyKey: "shared", context: {} });
    await expect(
      applyBalance({ userId: b.id, delta: 5, reason: "task_bonus", idempotencyKey: "shared", context: {} }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
    await expect(
      applyBalance({ userId: a.id, delta: 5, reason: "starter_case", idempotencyKey: "shared", context: {} }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("the DB itself refuses a negative balance (CHECK constraint)", async () => {
    const u = await mkUser(5);
    await expect(prisma.user.update({ where: { id: u.id }, data: { balance: -1 } })).rejects.toThrow();
  });
});

describe("createGiftRequestTx", () => {
  const make = (userId: string, campaignId: string, giftId: string) =>
    prisma.$transaction((tx) =>
      createGiftRequestTx(tx, { userId, campaignId, giftId, idempotencyKey: `request:${userId}:${campaignId}`, basis: {} }),
    );

  it("gives the LAST gift to exactly one of several simultaneous users", async () => {
    const { gift, campaign } = await mkCampaign(1);
    const users = await Promise.all(Array.from({ length: 6 }, () => mkUser()));
    const results = await Promise.all(users.map((u) => make(u.id, campaign.id, gift.id)));

    expect(results.filter((r) => r.status === "created")).toHaveLength(1);
    expect(results.filter((r) => r.status === "out_of_stock")).toHaveLength(5);
    expect(await prisma.request.count()).toBe(1);
    expect((await prisma.giftInstance.findUniqueOrThrow({ where: { id: gift.id } })).remaining).toBe(0);
  });

  it("is idempotent per user+campaign and never decrements stock twice", async () => {
    const { gift, campaign } = await mkCampaign(3);
    const u = await mkUser();
    const results = await Promise.all([1, 2, 3, 4].map(() => make(u.id, campaign.id, gift.id)));

    expect(results.filter((r) => r.status === "created")).toHaveLength(1);
    expect(results.filter((r) => r.status === "replayed")).toHaveLength(3);
    expect((await prisma.giftInstance.findUniqueOrThrow({ where: { id: gift.id } })).remaining).toBe(2);
  });

  it("enforces the per-user limit across campaigns", async () => {
    const { gift, campaign } = await mkCampaign(5, 1);
    const other = await prisma.campaign.create({ data: { title: "c2", kind: "direct", giftId: gift.id } });
    const u = await mkUser();
    expect((await make(u.id, campaign.id, gift.id)).status).toBe("created");
    expect((await make(u.id, other.id, gift.id)).status).toBe("limit_reached");
    expect((await prisma.giftInstance.findUniqueOrThrow({ where: { id: gift.id } })).remaining).toBe(4);
  });

  it("rolls the stock decrement back if the surrounding transaction fails", async () => {
    const { gift, campaign } = await mkCampaign(2);
    const u = await mkUser();
    await expect(
      prisma.$transaction(async (tx) => {
        await createGiftRequestTx(tx, { userId: u.id, campaignId: campaign.id, giftId: gift.id, idempotencyKey: "x", basis: {} });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect((await prisma.giftInstance.findUniqueOrThrow({ where: { id: gift.id } })).remaining).toBe(2);
    expect(await prisma.request.count()).toBe(0);
  });
});
