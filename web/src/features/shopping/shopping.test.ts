import { describe, expect, it } from "vitest";
import type { Stock } from "../stock/stockLabels";
import { splitShopping } from "./shopping";

function stock(id: string, need: Stock["need"]): Stock {
  return {
    product: { id, householdId: "h1", name: id, unit: "個", minimumStock: 3, status: "active" },
    quantity: 0,
    status: "ok",
    wanted: need === "wanted",
    need,
    shortage: 0,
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
