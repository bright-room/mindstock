import { describe, expect, it } from "vitest";
import {
  forecastLabel,
  matchesQuery,
  relativeTime,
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
    wanted: false,
    need: "none",
    shortage: 0,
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
    expect(statusLabel("ok")).toBe("在庫あり");
    expect(statusLabel("low")).toBe("在庫わずか");
    expect(statusLabel("out")).toBe("在庫切れ");
    expect(forecastLabel(15)).toBe("あと約15日");
  });
});

describe("relativeTime", () => {
  const now = new Date("2026-11-29T12:00:00+09:00");
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const HOUR = 60 * 60 * 1000;

  it("1 時間未満は「たった今」", () => {
    expect(relativeTime(ago(59 * 60 * 1000), now)).toBe("たった今");
  });

  it("24 時間未満は「N時間前」", () => {
    expect(relativeTime(ago(2 * HOUR), now)).toBe("2時間前");
  });

  it("7 日未満は「N日前」", () => {
    expect(relativeTime(ago(3 * 24 * HOUR), now)).toBe("3日前");
  });

  it("それ以上は M/D", () => {
    expect(relativeTime(ago(10 * 24 * HOUR), now)).toBe("11/19");
  });
});
