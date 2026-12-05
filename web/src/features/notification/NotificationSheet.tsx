import { EmptyState } from "../../ui/EmptyState";
import { ErrorState } from "../../ui/ErrorState";
import { ListGroup, ListRow } from "../../ui/ListGroup";
import { Sheet } from "../../ui/Sheet";
import { useStocks } from "../stock/useStocks";
import { stockAlerts, type StockAlert } from "./alerts";

type Props = {
  open: boolean;
  householdId: string;
  onClose: () => void;
  onOpenProduct: (productId: string) => void;
};

function alertText(alert: StockAlert): string {
  switch (alert.reason) {
    case "out":
      return "在庫を切らしています";
    case "low":
      return "そろそろ補充どきです";
    case "soon":
      return `あと約${alert.stock.forecastDays}日で切れそうです`;
  }
}

export function NotificationSheet({ open, householdId, onClose, onOpenProduct }: Props) {
  const stocks = useStocks(householdId);
  const alerts = stockAlerts(stocks.data ?? []);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="お知らせ"
      description="在庫減少のお知らせ（将来は Web Push で端末に通知）"
    >
      {stocks.isError ? (
        <ErrorState
          message="お知らせを読み込めませんでした"
          onRetry={() => void stocks.refetch()}
          retrying={stocks.isRefetching}
        />
      ) : alerts.length === 0 ? (
        <EmptyState title="お知らせはありません" />
      ) : (
        <div className="rounded-card bg-ground p-2">
          <ListGroup>
            {alerts.map((alert) => (
              <ListRow
                key={alert.stock.product.id}
                title={alert.stock.product.name}
                subtitle={alertText(alert)}
                onClick={() => {
                  onClose();
                  onOpenProduct(alert.stock.product.id);
                }}
              />
            ))}
          </ListGroup>
        </div>
      )}
    </Sheet>
  );
}
