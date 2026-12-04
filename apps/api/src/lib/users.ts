import { prisma, Prisma, type User } from "db";

export type TelegramProfile = {
  telegramId: bigint;
  username?: string | undefined;
  firstName?: string | undefined;
  languageCode?: string | undefined;
};

/**
 * Find the user by Telegram id or create a bare record. Safe under concurrent
 * first requests (the loser of the unique-constraint race re-reads). Display
 * fields are refreshed when Telegram reports a change — identity never
 * depends on them (username changes must not lose a balance, TZ §8).
 */
export async function findOrCreateUser(p: TelegramProfile): Promise<User> {
  const username = p.username ?? null;
  const firstName = p.firstName ?? null;
  const languageCode = p.languageCode ?? null;

  let user = await prisma.user.findUnique({ where: { telegramId: p.telegramId } });
  if (!user) {
    try {
      return await prisma.user.create({
        data: { telegramId: p.telegramId, username, firstName, languageCode },
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") throw err;
      user = await prisma.user.findUniqueOrThrow({ where: { telegramId: p.telegramId } });
    }
  }

  if (user.username !== username || user.firstName !== firstName || user.languageCode !== languageCode) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { username, firstName, languageCode },
    });
  }
  return user;
}
