import { describe, expect, it } from "vitest";
import type { Stock } from "../stock/stockLabels";
import { MAX_ALERTS, SOON_DAYS, stockAlerts } from "./alerts";

function stock(id: string, status: Stock["status"], forecastDays?: number): Stock {
  return {
    product: { id, householdId: "h1", name: `商品${id}`, unit: "個", minimumStock: 1 },
    quantity: 1,
    status,
    wanted: false,
    need: "none",
    shortage: 0,
    forecastDays,
  } as Stock;
}

describe("stockAlerts", () => {
  it("out・low・予測が近い ok だけを在庫一覧の順に拾う", () => {
    const alerts = stockAlerts([
      stock("1", "out"),
      stock("2", "low"),
      stock("3", "ok", 5),
      stock("4", "ok", 6),
      stock("5", "ok"),
    ]);
    expect(alerts.map((a) => [a.stock.product.id, a.reason])).toEqual([
      ["1", "out"],
      ["2", "low"],
      ["3", "soon"],
    ]);
    expect(SOON_DAYS).toBe(5);
  });

  it("先頭 6 件に絞る", () => {
    const stocks = Array.from({ length: 8 }, (_, i) => stock(String(i), "out"));
    expect(stockAlerts(stocks)).toHaveLength(MAX_ALERTS);
    expect(MAX_ALERTS).toBe(6);
  });

  it("low は予測が近くても reason は low", () => {
    expect(stockAlerts([stock("1", "low", 1)])[0].reason).toBe("low");
  });
});
