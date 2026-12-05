import { describe, expect, it } from "vitest";
import { parseJan } from "./jan";

describe("parseJan", () => {
  it("13 桁でチェックディジットが合えばその文字列を返す(前後の空白は無視)", () => {
    expect(parseJan("4901234567894")).toBe("4901234567894");
    expect(parseJan(" 4901234567894 ")).toBe("4901234567894");
  });

  it("8 桁の短縮タイプでチェックディジットが合えばその文字列を返す", () => {
    expect(parseJan("49012347")).toBe("49012347");
  });

  it.each(["4901234567890", "490123456789", "49012345678AB", "4901 234567894", "49012340", "4901234", "490123477"])(
    "%s は null",
    (input) => {
      expect(parseJan(input)).toBeNull();
    },
  );
});
