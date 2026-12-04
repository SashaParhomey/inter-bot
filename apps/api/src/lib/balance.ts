/**
 * Balance + gift-inventory mutation helpers. EVERY change to `user.balance`,
 * `gift_instance.remaining` or creation of a `request` goes through here.
 *
 * Concurrency model
 * -----------------
 * Every helper takes the row lock on the USER first (`SELECT … FOR UPDATE`),
 * and only then the gift row. One fixed lock order => no deadlocks, and all
 * operations of one user are serialized, so the idempotency lookup that
 * follows the lock cannot race with a duplicate request carrying the same
 * key (the loser blocks on the lock, then sees the winner's row and replays).
 * That makes the default READ COMMITTED isolation sufficient; we do not need
 * SERIALIZABLE (and its 40001 retry loops).
 *
 * Guarantees:
 *   1. Double-spend impossible: balance is read under the lock.
 *   2. Idempotency: same key => original result, balance not touched twice.
 *      The key identifies the semantic EVENT (who + why), not the amount: a
 *      randomly drawn prize differs between two racing requests, and the
 *      loser must get the winner's result. A key reused for a different
 *      user or reason is a bug, not a replay, and raises
 *      IdempotencyConflictError.
 *   3. Audit: each change writes a BalanceOp row with a `balanceAfter` snapshot.
 *   4. Last gift: two concurrent buyers => exactly one reservation.
 *
 * The `*Tx` variants join a caller's transaction so a milestone completion,
 * its bonus and the gift request commit (or roll back) together.
 *
 * Covers TZ §8 acceptance cases.
 */
import {
  prisma,
  type BalanceOp,
  type BalanceOpReason,
  type Prisma,
  type Request,
} from "db";

export type Tx = Prisma.TransactionClient;

export class IdempotencyConflictError extends Error {
  constructor(key: string) {
    super(`idempotency key reused with different parameters: ${key}`);
    this.name = "IdempotencyConflictError";
  }
}

/** Row-lock the user and return the current balance. Always lock the user BEFORE any gift row. */
export async function lockUser(tx: Tx, userId: string): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ balance: number }>>`
    SELECT "balance" FROM "User" WHERE "id" = ${userId} FOR UPDATE
  `;
  if (rows.length === 0) throw new Error(`user not found: ${userId}`);
  return rows[0]!.balance;
}

// ─── Balance ─────────────────────────────────────────────────────────────────

export type ApplyBalanceInput = {
  userId: string;
  delta: number; // signed integer. negative = spend.
  reason: BalanceOpReason;
  idempotencyKey: string; // caller-chosen, globally unique
  context: Prisma.InputJsonValue;
};

export type ApplyBalanceResult =
  | { status: "applied"; op: BalanceOp; newBalance: number }
  | { status: "replayed"; op: BalanceOp; newBalance: number } // key existed, no-op
  | { status: "insufficient"; currentBalance: number };

export async function applyBalanceTx(tx: Tx, input: ApplyBalanceInput): Promise<ApplyBalanceResult> {
  if (!Number.isSafeInteger(input.delta)) throw new Error("delta must be an integer");

  const current = await lockUser(tx, input.userId);

  // Idempotency — after the lock, so a concurrent twin has already committed.
  const existing = await tx.balanceOp.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (existing.userId !== input.userId || existing.reason !== input.reason) {
      throw new IdempotencyConflictError(input.idempotencyKey);
    }
    return { status: "replayed", op: existing, newBalance: current };
  }

  if (input.delta < 0 && current + input.delta < 0) {
    return { status: "insufficient", currentBalance: current };
  }

  const next = current + input.delta;
  await tx.user.update({ where: { id: input.userId }, data: { balance: next } });
  const op = await tx.balanceOp.create({
    data: {
      userId: input.userId,
      delta: input.delta,
      balanceAfter: next,
      reason: input.reason,
      idempotencyKey: input.idempotencyKey,
      context: input.context,
    },
  });
  return { status: "applied", op, newBalance: next };
}

/** Standalone variant: opens its own transaction. */
export function applyBalance(input: ApplyBalanceInput): Promise<ApplyBalanceResult> {
  return prisma.$transaction((tx) => applyBalanceTx(tx, input));
}

// ─── Gift inventory / requests ───────────────────────────────────────────────

/**
 * Reserve one unit of a gift. Caller MUST already hold the user lock
 * (lockUser / applyBalanceTx) to respect the lock order. Returns null if the
 * gift is out of stock.
 */
export async function tryReserveGift(giftId: string, tx: Tx) {
  const rows = await tx.$queryRaw<Array<{ remaining: number }>>`
    SELECT "remaining" FROM "GiftInstance" WHERE "id" = ${giftId} FOR UPDATE
  `;
  if (rows.length === 0) throw new Error(`gift not found: ${giftId}`);
  if (rows[0]!.remaining <= 0) return null;
  return tx.giftInstance.update({
    where: { id: giftId },
    data: { remaining: { decrement: 1 } },
  });
}

export type CreateGiftRequestInput = {
  userId: string;
  campaignId: string;
  giftId: string;
  idempotencyKey: string;
  /** Snapshot of what qualified the user (friend ids, completion ids, timestamps). */
  basis: Prisma.InputJsonValue;
};

export type CreateGiftRequestResult =
  | { status: "created"; request: Request }
  | { status: "replayed"; request: Request }
  | { status: "out_of_stock" }
  | { status: "limit_reached" };

/**
 * Atomically: check per-user limit, reserve a unit of stock, create the
 * Request. Idempotent on `idempotencyKey`. Never creates a request for a gift
 * that is out of stock — the user is left whole.
 */
export async function createGiftRequestTx(tx: Tx, input: CreateGiftRequestInput): Promise<CreateGiftRequestResult> {
  await lockUser(tx, input.userId);

  const existing = await tx.request.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (existing) {
    if (existing.userId !== input.userId || existing.giftId !== input.giftId) {
      throw new IdempotencyConflictError(input.idempotencyKey);
    }
    return { status: "replayed", request: existing };
  }

  const gifts = await tx.$queryRaw<Array<{ remaining: number; perUserLimit: number }>>`
    SELECT "remaining", "perUserLimit" FROM "GiftInstance" WHERE "id" = ${input.giftId} FOR UPDATE
  `;
  if (gifts.length === 0) throw new Error(`gift not found: ${input.giftId}`);
  const { remaining, perUserLimit } = gifts[0]!;

  const alreadyHas = await tx.request.count({
    where: { userId: input.userId, giftId: input.giftId, status: { not: "rejected" } },
  });
  if (alreadyHas >= perUserLimit) return { status: "limit_reached" };
  if (remaining <= 0) return { status: "out_of_stock" };

  await tx.giftInstance.update({ where: { id: input.giftId }, data: { remaining: { decrement: 1 } } });
  const request = await tx.request.create({
    data: {
      userId: input.userId,
      campaignId: input.campaignId,
      giftId: input.giftId,
      idempotencyKey: input.idempotencyKey,
      basis: input.basis,
    },
  });
  return { status: "created", request };
}
