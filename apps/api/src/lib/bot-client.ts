/**
 * api -> bot calls. The Bot API (getChatMember) is only reachable with the bot
 * token, which lives in apps/bot — so the API asks the bot instead of holding
 * a second copy of the token (ENGINEERING.md rule 3).
 */
import { CheckSubscriptionResponse, InternalSecretHeader, type SubscriptionStatus } from "shared";

export async function checkSubscription(telegramId: bigint): Promise<SubscriptionStatus> {
  const base = process.env.BOT_INTERNAL_URL;
  const secret = process.env.INTERNAL_SECRET;
  if (!base || !secret) throw new Error("BOT_INTERNAL_URL / INTERNAL_SECRET env missing");

  try {
    const res = await fetch(`${base}/internal/check-subscription`, {
      method: "POST",
      headers: { "content-type": "application/json", [InternalSecretHeader]: secret },
      body: JSON.stringify({ telegramId: telegramId.toString() }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return "unknown";
    return CheckSubscriptionResponse.parse(await res.json()).status;
  } catch {
    return "unknown";
  }
}
