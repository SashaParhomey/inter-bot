import { getInitData } from "./telegram";

const BASE = import.meta.env.VITE_API_URL ?? "";
const HEADER = "x-telegram-init-data";

export class ApiError extends Error {
  constructor(public code: string, public status: number, msg?: string) {
    super(msg ?? code);
  }
}

/**
 * The server always answers `{ ok: true, data }` or `{ ok: false, error }`.
 * Anything else (proxy error page, network cut mid-body) is an "internal" error.
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json");
  headers.set(HEADER, getInitData());

  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const body = await res.json().catch(() => null);

  if (!res.ok || body?.ok !== true) {
    throw new ApiError(body?.error?.code ?? "internal", res.status, body?.error?.message);
  }
  return body.data as T;
}
