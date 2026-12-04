/**
 * Audit log for moderator and owner actions.
 *
 * TZ §6: "Любое решение сохраняет автора, время, старое и новое состояние."
 * Call this from EVERY admin-side mutation, passing the SAME transaction
 * client as the mutation itself so both commit or neither does:
 *
 *   await prisma.$transaction(async (tx) => {
 *     …mutate with tx…
 *     await writeAudit({ … }, tx);
 *   });
 */
import { prisma, type Prisma } from "db";

export type AuditInput = {
  actorId: string;
  targetKind: "request" | "campaign" | "task_version" | "balance" | "gift_instance";
  targetId: string;
  action: string;
  before: Prisma.InputJsonValue;
  after: Prisma.InputJsonValue;
  reason?: string;
};

export async function writeAudit(input: AuditInput, tx?: Prisma.TransactionClient) {
  const client = tx ?? prisma;
  const { reason, ...rest } = input;
  return client.moderatorAction.create({ data: reason === undefined ? rest : { ...rest, reason } });
}
