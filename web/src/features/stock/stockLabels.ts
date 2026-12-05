import type { components } from "../../api/schema.gen";

export type Stock = components["schemas"]["Stock"];
export type StockStatus = components["schemas"]["StockStatus"];

// 数量・在庫数の上限(サーバの stock.MaxQuantity と同じ)。入力欄の即時チェックに使う。
export const MAX_QUANTITY = 999_999;

export function statusLabel(status: StockStatus): string {
  switch (status) {
    case "ok":
      return "在庫あり";
    case "low":
      return "在庫わずか";
    case "out":
      return "在庫切れ";
  }
}

export function forecastLabel(days: number): string {
  return `あと約${days}日`;
}

// 変動の発生時刻を「たった今 / N時間前 / N日前 / M/D」で表す。
export function relativeTime(at: Date, now: Date): string {
  const hours = Math.floor((now.getTime() - at.getTime()) / (60 * 60 * 1000));
  if (hours < 1) {
    return "たった今";
  }
  if (hours < 24) {
    return `${hours}時間前`;
  }
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `${days}日前`;
  }
  return `${at.getMonth() + 1}/${at.getDate()}`;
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
    if (soonest === undefined || stock.forecastDays < (soonest.forecastDays ?? Infinity)) {
      soonest = stock;
    }
  }
  return soonest;
}

// 読み取った JAN と同じ商品の在庫を返す。JAN を持たない商品には一致しない。
export function findStockByJan(stocks: Stock[], jan: string): Stock | undefined {
  return stocks.find((s) => s.product.jan === jan);
}
