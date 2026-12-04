/**
 * Telegram Mini App initData validation.
 *
 * Reference: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 * The client sends `window.Telegram.WebApp.initData` as-is (percent-encoded
 * query string). The server computes HMAC-SHA256 over a sorted, newline-
 * separated form of the fields using a key derived from the bot token, and
 * checks it matches the `hash` parameter.
 *
 * This file does nothing else — no DB, no logging, no HTTP. It is unit-
 * testable in isolation. Do not add dependencies.
 */
import { createHmac } from "node:crypto";

export type ValidatedInitData = {
  /** Telegram user id — stable, use as the primary identity key. */
  telegramId: bigint;
  username?: string | undefined;
  firstName?: string | undefined;
  languageCode?: string | undefined;
  /** Deep-link payload (?start=xxx). Opaque. */
  startParam?: string | undefined;
  /** Seconds since epoch, from the signed payload. */
  authDate: number;
  /** The raw initData for logging / replay-debugging. Never log this to disk. */
  raw: string;
};

export class InitDataError extends Error {
  constructor(public code: InitDataErrorCode, message?: string) {
    super(message ?? code);
    this.name = "InitDataError";
  }
}

export type InitDataErrorCode =
  | "missing_hash"
  | "missing_user"
  | "bad_signature"
  | "expired"
  | "malformed";

export type ValidateOptions = {
  /** Bot token from @BotFather. Server-only secret. */
  botToken: string;
  /** Max age of the signed data. TZ defaults to 86400s (24h). */
  ttlSeconds: number;
  /** Override for tests. Defaults to Date.now()/1000. */
  nowSeconds?: () => number;
};

/**
 * Validate a raw initData string.
 * Throws `InitDataError` on any failure.
 */
export function validateInitData(raw: string, opts: ValidateOptions): ValidatedInitData {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new InitDataError("malformed", "initData is empty");
  }

  // Parse the query string. Telegram's docs say to treat it as x-www-form-urlencoded.
  const params = new URLSearchParams(raw);
  const hash = params.get("hash");
  if (!hash) throw new InitDataError("missing_hash");

  // Build the data-check-string: sort all keys except `hash`, join as key=value\n…
  const pairs: string[] = [];
  for (const [k, v] of params.entries()) {
    if (k === "hash") continue;
    pairs.push(`${k}=${v}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join("\n");

  // Secret key = HMAC-SHA256("WebAppData", bot_token).
  const secretKey = createHmac("sha256", "WebAppData").update(opts.botToken).digest();
  const expected = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");

  if (!timingSafeEqualHex(expected, hash)) {
    throw new InitDataError("bad_signature");
  }

  // Age check
  const authDateRaw = params.get("auth_date");
  const authDate = authDateRaw ? Number(authDateRaw) : NaN;
  if (!Number.isFinite(authDate)) throw new InitDataError("malformed", "auth_date missing");
  const now = opts.nowSeconds ? opts.nowSeconds() : Math.floor(Date.now() / 1000);
  if (now - authDate > opts.ttlSeconds) throw new InitDataError("expired");
  // A signed payload from the future means a broken clock or a replay trick.
  if (authDate - now > FUTURE_SKEW_SECONDS) throw new InitDataError("malformed", "auth_date in the future");

  // User payload
  const userJson = params.get("user");
  if (!userJson) throw new InitDataError("missing_user");
  let user: { id: number; username?: string; first_name?: string; language_code?: string };
  try {
    user = JSON.parse(userJson);
  } catch {
    throw new InitDataError("malformed", "user json");
  }
  if (typeof user.id !== "number") throw new InitDataError("malformed", "user.id");

  return {
    telegramId: BigInt(user.id),
    username: user.username,
    firstName: user.first_name,
    languageCode: user.language_code,
    startParam: params.get("start_param") ?? undefined,
    authDate,
    raw,
  };
}

/** Tolerated clock skew between Telegram and this server. */
const FUTURE_SKEW_SECONDS = 60;

/**
 * Same as {@link validateInitData}, but reads the bot token from
 * `process.env.BOT_TOKEN`. This is the ONLY way apps/api touches the token:
 * the HMAC scheme needs it, and ENGINEERING.md rule 3 allows it in this package.
 */
export function validateInitDataFromEnv(raw: string, opts: { ttlSeconds: number }): ValidatedInitData {
  return validateInitData(raw, { botToken: requireBotToken(), ttlSeconds: opts.ttlSeconds });
}

/** Throws at startup if BOT_TOKEN is not configured. */
export function requireBotToken(): string {
  const token = process.env.BOT_TOKEN;
  if (!token) throw new Error("BOT_TOKEN env missing");
  return token;
}

/** Constant-time compare for hex strings of equal length. */
function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
