import type { Stock } from "../stock/stockLabels";

// need で自動(在庫が少ない)と手動(自分で追加)に分ける。順は在庫一覧の順。
export function splitShopping(stocks: Stock[]): { auto: Stock[]; manual: Stock[] } {
  return {
    auto: stocks.filter((s) => s.need === "shortage"),
    manual: stocks.filter((s) => s.need === "wanted"),
  };
}
