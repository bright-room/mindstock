import type { Stock } from "../stock/stockLabels";

// need で自動(在庫が少ない)と手動(自分で追加)に分ける。順は在庫一覧の順。
export function splitShopping(stocks: Stock[]): { auto: Stock[]; manual: Stock[] } {
  return {
    auto: stocks.filter((s) => s.need === "shortage"),
    manual: stocks.filter((s) => s.need === "wanted"),
  };
}

// 最低在庫に足りない数。足りていれば 0。
export function shortageOf(stock: Stock): number {
  return Math.max(stock.product.minimumStock - stock.quantity, 0);
}
