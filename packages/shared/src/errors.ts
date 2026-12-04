/**
 * All API errors use a code from this enum, so clients can i18n them.
 * NEVER return a raw error.message from an internal exception — map here first.
 */
export const ErrorCode = {
  Unauthorized: "unauthorized",
  Forbidden: "forbidden",
  BadInitData: "bad_init_data",
  ExpiredInitData: "expired_init_data",
  NotFound: "not_found",
  AlreadyDone: "already_done",
  InsufficientBalance: "insufficient_balance",
  OutOfStock: "out_of_stock",
  SubscriptionRequired: "subscription_required",
  SubscriptionCheckFailed: "subscription_check_failed",
  LimitReached: "limit_reached",
  RateLimited: "rate_limited",
  WrongCode: "wrong_code",
  ValidationFailed: "validation_failed",
  Internal: "internal",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

const ERROR_CODES: ReadonlySet<string> = new Set(Object.values(ErrorCode));
export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && ERROR_CODES.has(value);
}

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string } };
