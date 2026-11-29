import { describe, expect, it } from "vitest";
import {
  forecastLabel,
  matchesQuery,
  soonestForecast,
  statusLabel,
  type Stock,
} from "./stockLabels";

function stock(name: string, forecastDays?: number): Stock {
  return {
    product: {
      id: name,
      householdId: "h1",
      name,
      unit: "個",
      minimumStock: 1,
      status: "active",
    },
    quantity: 1,
    status: "ok",
    forecastDays,
  };
}

describe("matchesQuery", () => {
  it("前後の空白を除いて部分一致する", () => {
    expect(matchesQuery(stock("トイレットペーパー"), " トイレ ")).toBe(true);
  });
  it("大文字小文字を区別しない", () => {
    expect(matchesQuery(stock("abc洗剤"), "ABC")).toBe(true);
  });
  it("空白のみは常に一致する", () => {
    expect(matchesQuery(stock("なんでも"), "   ")).toBe(true);
  });
  it("一致しなければ false", () => {
    expect(matchesQuery(stock("緑茶"), "米")).toBe(false);
  });
});

describe("soonestForecast", () => {
  it("予測なしだけなら undefined", () => {
    expect(soonestForecast([stock("a"), stock("b")])).toBeUndefined();
  });
  it("最小を返し、同値は先の要素", () => {
    const first = stock("first", 3);
    expect(soonestForecast([stock("x", 5), first, stock("y", 3)])).toBe(first);
  });
});

describe("ラベル", () => {
  it("状態と予測", () => {
    expect(statusLabel("ok")).toBe("十分");
    expect(statusLabel("low")).toBe("そろそろ");
    expect(statusLabel("out")).toBe("切らし中");
    expect(forecastLabel(15)).toBe("あと約15日");
  });
});
