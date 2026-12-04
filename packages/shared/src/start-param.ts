/**
 * Deep-link payload format (Telegram allows [A-Za-z0-9_-], max 64 chars):
 *
 *   pl_<placementToken>            ad placement only
 *   ref_<userId>                   referral only
 *   pl_<placementToken>_ref_<id>   both
 *   <token>                        legacy: a bare token is a placement token
 *
 * Placement tokens must NOT contain "_" (it is the segment separator).
 * Payloads are opaque ids only — never personal data (ENGINEERING.md rule 4).
 */
export type ParsedStartParam = {
  placementToken?: string;
  referrerCode?: string;
};

const START_RE = /^(?:pl_([A-Za-z0-9-]+))?(?:_?ref_([A-Za-z0-9]+))?$/;
const SAFE_RE = /^[A-Za-z0-9_-]+$/;

export function parseStartParam(sp: string | null | undefined): ParsedStartParam {
  if (!sp || sp.length > 64 || !SAFE_RE.test(sp)) return {};

  const m = START_RE.exec(sp);
  if (m && (m[1] || m[2])) {
    const out: ParsedStartParam = {};
    if (m[1]) out.placementToken = m[1];
    if (m[2]) out.referrerCode = m[2];
    return out;
  }

  // Legacy single-token form: `?start=test`.
  if (!sp.includes("_")) return { placementToken: sp };
  return {};
}

export function buildStartParam(parts: ParsedStartParam): string {
  const segs: string[] = [];
  if (parts.placementToken) segs.push(`pl_${parts.placementToken}`);
  if (parts.referrerCode) segs.push(`ref_${parts.referrerCode}`);
  return segs.join("_");
}
