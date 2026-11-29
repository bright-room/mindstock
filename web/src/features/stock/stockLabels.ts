import type { components } from "../../api/schema.gen";

export type Stock = components["schemas"]["Stock"];
export type StockStatus = components["schemas"]["StockStatus"];

export function statusLabel(status: StockStatus): string {
  switch (status) {
    case "ok":
      return "十分";
    case "low":
      return "そろそろ";
    case "out":
      return "切らし中";
  }
}

export function forecastLabel(days: number): string {
  return `あと約${days}日`;
}

// 前後の空白を除いた query が空なら全件一致。それ以外は商品名への大文字小文字を区別しない部分一致。
export function matchesQuery(stock: Stock, query: string): boolean {
  const q = query.trim().toLowerCase();
  return q === "" || stock.product.name.toLowerCase().includes(q);
}

// 予測日数が最小の在庫(同値は先の要素)。予測を持つものが無ければ undefined。
export function soonestForecast(stocks: Stock[]): Stock | undefined {
  let soonest: Stock | undefined;
  for (const stock of stocks) {
    if (stock.forecastDays === undefined) {
      continue;
    }
    if (
      soonest === undefined ||
      stock.forecastDays < (soonest.forecastDays ?? Infinity)
    ) {
      soonest = stock;
    }
  }
  return soonest;
}
