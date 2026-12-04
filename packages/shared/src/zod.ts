import { z } from "zod";

/** Every protected endpoint accepts initData in this header. */
export const InitDataHeader = "x-telegram-init-data";

/** Service-to-service calls (bot <-> api) carry a shared secret in this header. */
export const InternalSecretHeader = "x-internal-secret";

/** Success envelope: `{ ok: true, data }`. Errors are built by the API error handler. */
export const envelope = <T extends z.ZodTypeAny>(data: T) =>
  z.object({ ok: z.literal(true), data });

export const AuthResponse = z.object({
  user: z.object({
    id: z.string(),
    telegramId: z.string(),      // BigInt -> string over the wire
    username: z.string().nullish(),
    firstName: z.string().nullish(),
    balance: z.number().int(),
    role: z.enum(["user", "moderator", "owner"]),
    isSubscribed: z.boolean(),
  }),
  // Campaign the user arrived under, if any
  campaign: z.object({
    id: z.string(),
    title: z.string(),
    description: z.string().nullish(),
    kind: z.enum(["direct", "shop"]),
    gift: z.object({
      id: z.string(),
      title: z.string(),
      imageUrl: z.string().nullish(),
      remaining: z.number().int(),
    }),
  }).nullable(),
});
export type AuthResponse = z.infer<typeof AuthResponse>;

export const OpenCaseResponse = z.object({
  roundId: z.string(),
  // What the user won
  prize: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("points"), amount: z.number().int() }),
    z.object({ kind: z.literal("gift"), giftId: z.string(), title: z.string() }),
  ]),
  newBalance: z.number().int(),
});
export type OpenCaseResponse = z.infer<typeof OpenCaseResponse>;

export const ProgressResponse = z.object({
  friends: z.array(z.object({
    id: z.string(),
    firstName: z.string().nullish(),
    status: z.enum(["joined", "subscribed", "activated"]),
    joinedAt: z.string(),
  })),
  activeFriendsCount: z.number().int(),
  nextMilestone: z.number().int().nullable(),
});
export type ProgressResponse = z.infer<typeof ProgressResponse>;

export const AdminRequestDecision = z.object({
  requestId: z.string(),
  decision: z.enum(["approve", "reject", "mark_delivered"]),
  reason: z.string().optional(),
  deliveryProof: z.string().optional(),
});
export type AdminRequestDecision = z.infer<typeof AdminRequestDecision>;

export const SubscriptionCheckResponse = z.object({
  isSubscribed: z.boolean(),
  /** Points granted by THIS call (0 on repeat checks). */
  bonusPoints: z.number().int(),
  newBalance: z.number().int(),
});
export type SubscriptionCheckResponse = z.infer<typeof SubscriptionCheckResponse>;

// ─── bot -> api ──────────────────────────────────────────────────────────────

export const BotStartBody = z.object({
  telegramId: z.string().regex(/^\d{1,20}$/),
  username: z.string().max(64).optional(),
  firstName: z.string().max(256).optional(),
  languageCode: z.string().max(16).optional(),
  /** Raw deep-link payload after `/start`. Opaque; parsed by parseStartParam. */
  payload: z.string().max(64).optional(),
  /** Was the user in the channel before first /start? null = Telegram said "unknown". */
  preExistingMember: z.boolean().nullable(),
});
export type BotStartBody = z.infer<typeof BotStartBody>;

// ─── api -> bot ──────────────────────────────────────────────────────────────

export const CheckSubscriptionBody = z.object({
  telegramId: z.string().regex(/^\d{1,20}$/),
});
export type CheckSubscriptionBody = z.infer<typeof CheckSubscriptionBody>;

export const SubscriptionStatus = z.enum(["member", "not_member", "unknown"]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatus>;

export const CheckSubscriptionResponse = z.object({ status: SubscriptionStatus });
export type CheckSubscriptionResponse = z.infer<typeof CheckSubscriptionResponse>;
