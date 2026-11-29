import type { Stock } from "../stock/stockLabels";

export const SOON_DAYS = 5;
export const MAX_ALERTS = 6;

export type StockAlert = { stock: Stock; reason: "out" | "low" | "soon" };

function reasonOf(stock: Stock): StockAlert["reason"] | undefined {
  switch (stock.status) {
    case "out":
      return "out";
    case "low":
      return "low";
    default:
      return stock.forecastDays !== undefined && stock.forecastDays <= SOON_DAYS
        ? "soon"
        : undefined;
  }
}

// 在庫一覧の順に、通知の対象を先頭 MAX_ALERTS 件まで拾う。
export function stockAlerts(stocks: Stock[]): StockAlert[] {
  const alerts: StockAlert[] = [];
  for (const stock of stocks) {
    const reason = reasonOf(stock);
    if (reason !== undefined) {
      alerts.push({ stock, reason });
    }
  }
  return alerts.slice(0, MAX_ALERTS);
}
