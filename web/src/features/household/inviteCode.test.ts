import { describe, expect, it } from "vitest";
import { isValidCode, normalizeCode } from "./inviteCode";

describe("inviteCode", () => {
  it("前後の空白を除き大文字にする", () => {
    expect(normalizeCode(" k7m2pq ")).toBe("K7M2PQ");
    expect(isValidCode(normalizeCode(" k7m2pq "))).toBe(true);
  });
  it("紛らわしい文字を含むコードは無効", () => {
    expect(isValidCode("K7M2P0")).toBe(false);
  });
  it("6 文字でないコードは無効", () => {
    expect(isValidCode("K7M2P")).toBe(false);
    expect(isValidCode("K7M2PQR")).toBe(false);
  });
});
