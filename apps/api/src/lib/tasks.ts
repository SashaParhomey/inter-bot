/**
 * Task completion + bonus, in the CALLER's transaction.
 *
 * "Once per user per logical task" is enforced twice: by the lookup here
 * (under the user lock) and by the DB unique index Completion(userId, taskKey).
 * Editing a task creates a new TaskVersion with the same taskKey, so a rule
 * edit can't be used to earn the bonus again (ENGINEERING.md rule 7).
 */
import type { BalanceOpReason, Completion, Prisma, TaskVersion } from "db";
import { applyBalanceTx, lockUser, type Tx } from "./balance.js";

export type GrantTaskInput = {
  userId: string;
  task: TaskVersion;
  /** e.g. `milestone:<userId>:<taskKey>`. The bonus op uses `<key>:bonus`. */
  idempotencyKey: string;
  reason: BalanceOpReason;
  /** Extra context stored with the balance op (friend ids etc.). */
  context?: Prisma.InputJsonObject;
};

export type GrantTaskResult =
  | { granted: true; completion: Completion; bonusPoints: number }
  | { granted: false; completion: Completion };

export async function grantTaskTx(tx: Tx, input: GrantTaskInput): Promise<GrantTaskResult> {
  const { userId, task, idempotencyKey } = input;
  await lockUser(tx, userId);

  const existing = await tx.completion.findFirst({
    where: { OR: [{ idempotencyKey }, { userId, taskKey: task.taskKey }] },
  });
  if (existing) return { granted: false, completion: existing };

  const completion = await tx.completion.create({
    data: {
      userId,
      taskVersionId: task.id,
      taskKey: task.taskKey,
      idempotencyKey,
      // Defensive copy of the rules under which the bonus was granted.
      ruleSnapshot: {
        kind: task.kind,
        version: task.version,
        rewardPoints: task.rewardPoints,
        config: task.config as Prisma.InputJsonValue,
      },
    },
  });

  if (task.rewardPoints > 0) {
    const r = await applyBalanceTx(tx, {
      userId,
      delta: task.rewardPoints,
      reason: input.reason,
      idempotencyKey: `${idempotencyKey}:bonus`,
      context: { taskVersionId: task.id, taskKey: task.taskKey, version: task.version, ...input.context },
    });
    if (r.status === "insufficient") throw new Error("impossible: credit rejected");
  }
  return { granted: true, completion, bonusPoints: task.rewardPoints };
}
