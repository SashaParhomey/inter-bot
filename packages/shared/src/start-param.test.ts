import { describe, it, expect } from "vitest";
import { parseStartParam, buildStartParam } from "./start-param.js";

describe("parseStartParam", () => {
  it("parses placement only", () => {
    expect(parseStartParam("pl_test")).toEqual({ placementToken: "test" });
  });
  it("parses referral only", () => {
    expect(parseStartParam("ref_clx123")).toEqual({ referrerCode: "clx123" });
  });
  it("parses both", () => {
    expect(parseStartParam("pl_test-1_ref_clx123")).toEqual({ placementToken: "test-1", referrerCode: "clx123" });
  });
  it("treats a bare token as a placement (legacy)", () => {
    expect(parseStartParam("test")).toEqual({ placementToken: "test" });
  });
  it("ignores garbage, empty and oversize input", () => {
    expect(parseStartParam("")).toEqual({});
    expect(parseStartParam(undefined)).toEqual({});
    expect(parseStartParam("a_b_c")).toEqual({});
    expect(parseStartParam("pl_x y")).toEqual({});
    expect(parseStartParam("x".repeat(65))).toEqual({});
  });
  it("round-trips", () => {
    const p = { placementToken: "abc", referrerCode: "u1" };
    expect(parseStartParam(buildStartParam(p))).toEqual(p);
  });
});
