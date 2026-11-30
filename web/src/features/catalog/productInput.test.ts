import { describe, expect, it } from "vitest";
import { parseMinimumStock } from "./productInput";

describe("parseMinimumStock", () => {
  it("0 以上 999,999 以下の整数を受け付ける", () => {
    expect(parseMinimumStock("0")).toBe(0);
    expect(parseMinimumStock(" 3 ")).toBe(3);
    expect(parseMinimumStock("999999")).toBe(999999);
  });

  it("上限超え・負数・小数・空は null", () => {
    expect(parseMinimumStock("1000000")).toBeNull();
    expect(parseMinimumStock("-1")).toBeNull();
    expect(parseMinimumStock("1.5")).toBeNull();
    expect(parseMinimumStock("")).toBeNull();
  });
});
