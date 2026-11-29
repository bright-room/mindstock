import Drawer from "@mui/material/Drawer";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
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
    <Drawer anchor="bottom" open={open} onClose={onClose}>
      <div className="mx-auto flex w-full max-w-xl flex-col gap-2 p-4">
        <Typography variant="h6" component="h2">
          お知らせ
        </Typography>
        <Typography variant="body2">在庫減少のお知らせ（将来は Web Push で端末に通知）</Typography>
        <List>
          {alerts.map((alert) => (
            <ListItemButton
              key={alert.stock.product.id}
              onClick={() => {
                onClose();
                onOpenProduct(alert.stock.product.id);
              }}
            >
              <ListItemText primary={alert.stock.product.name} secondary={alertText(alert)} />
            </ListItemButton>
          ))}
        </List>
      </div>
    </Drawer>
  );
}
