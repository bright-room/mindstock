import { describe, expect, it } from "vitest";
import type { Stock } from "../stock/stockLabels";
import { shortageOf, splitShopping } from "./shopping";

function stock(id: string, need: Stock["need"], quantity = 0, minimumStock = 3): Stock {
  return {
    product: { id, householdId: "h1", name: id, unit: "個", minimumStock, status: "active" },
    quantity,
    status: "ok",
    wanted: need === "wanted",
    need,
  };
}

describe("splitShopping", () => {
  it("need で自動と手動に分け、none は含めない", () => {
    const { auto, manual } = splitShopping([
      stock("a", "shortage"),
      stock("b", "wanted"),
      stock("c", "none"),
    ]);
    expect(auto.map((s) => s.product.id)).toEqual(["a"]);
    expect(manual.map((s) => s.product.id)).toEqual(["b"]);
  });
});

describe("shortageOf", () => {
  it("最低在庫との差を返し、負にしない", () => {
    expect(shortageOf(stock("a", "shortage", 1, 3))).toBe(2);
    expect(shortageOf(stock("a", "shortage", 5, 3))).toBe(0);
    expect(shortageOf(stock("a", "shortage", -1, 3))).toBe(4);
  });
});
