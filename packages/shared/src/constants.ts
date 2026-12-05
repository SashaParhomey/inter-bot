/**
 * Test values. Real numbers approved by owner before paid campaign start
 * (see TZ §1 — "Боевые значения утверждает владелец до закупа").
 */
export const POINTS = {
  STARTER_CASE_MIN: 10,
  STARTER_CASE_MAX: 50,
  SUBSCRIBE_BONUS: 50,
  ACTIVE_FRIEND_BONUS: 100,
} as const;

export const LIMITS = {
  POST_CODE_ATTEMPTS_PER_HOUR: 5,
  POST_CODE_ATTEMPTS_GLOBAL_PER_MIN: 60,
  INITDATA_TTL_SECONDS: 86400,
  REQUEST_HANDLING_HOURS: 72,
} as const;
