import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import { validateInitData, InitDataError } from "./index.js";

/**
 * Helper: construct a valid initData string for test bot token. This lets
 * us test the real HMAC path without a live Telegram client.
 */
function makeInitData(
  botToken: string,
  payload: Record<string, string>,
): string {
  const entries = Object.entries(payload).sort(([a], [b]) => a.localeCompare(b));
  const dataCheck = entries.map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", secret).update(dataCheck).digest("hex");
  const qs = new URLSearchParams(payload);
  qs.set("hash", hash);
  return qs.toString();
}

/** InitDataError carries a machine-readable `code`; the message is free text. */
function codeOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof InitDataError ? e.code : `unexpected: ${String(e)}`;
  }
  return undefined;
}

const TOKEN = "123:abcdef";
const now = () => 1_700_000_000;
const user = JSON.stringify({ id: 42, username: "neo", first_name: "Neo", language_code: "ru" });

describe("validateInitData", () => {
  it("accepts a correctly signed payload", () => {
    const raw = makeInitData(TOKEN, { user, auth_date: String(now()), query_id: "q1" });
    const out = validateInitData(raw, { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now });
    expect(out.telegramId).toBe(42n);
    expect(out.username).toBe("neo");
  });

  it("extracts start_param", () => {
    const raw = makeInitData(TOKEN, { user, auth_date: String(now()), start_param: "campaign-7" });
    const out = validateInitData(raw, { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now });
    expect(out.startParam).toBe("campaign-7");
  });

  it("rejects wrong signature", () => {
    const raw = makeInitData("BAD:TOKEN", { user, auth_date: String(now()) });
    expect(() => validateInitData(raw, { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now }))
      .toThrow(InitDataError);
  });

  it("rejects expired payload", () => {
    const raw = makeInitData(TOKEN, { user, auth_date: String(now() - 100_000) });
    expect(() => validateInitData(raw, { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now }))
      .toThrowError(/expired/);
  });

  it("rejects missing hash", () => {
    const qs = new URLSearchParams({ user, auth_date: String(now()) }).toString();
    expect(() => validateInitData(qs, { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now }))
      .toThrowError(/missing_hash/);
  });

  it("rejects missing user", () => {
    const raw = makeInitData(TOKEN, { auth_date: String(now()) });
    expect(() => validateInitData(raw, { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now }))
      .toThrowError(/missing_user/);
  });

  it("rejects auth_date far in the future", () => {
    const raw = makeInitData(TOKEN, { user, auth_date: String(now() + 3600) });
    expect(codeOf(() => validateInitData(raw, { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now })))
      .toBe("malformed");
  });

  it("tolerates small clock skew", () => {
    const raw = makeInitData(TOKEN, { user, auth_date: String(now() + 10) });
    expect(() => validateInitData(raw, { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now }))
      .not.toThrow();
  });

  it("rejects tampered user field", () => {
    const raw = makeInitData(TOKEN, { user, auth_date: String(now()) });
    const params = new URLSearchParams(raw);
    params.set("user", JSON.stringify({ id: 999 }));
    expect(() => validateInitData(params.toString(), { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now }))
      .toThrowError(/bad_signature/);
  });

  it("rejects empty string", () => {
    expect(codeOf(() => validateInitData("", { botToken: TOKEN, ttlSeconds: 86400, nowSeconds: now })))
      .toBe("malformed");
  });
});
