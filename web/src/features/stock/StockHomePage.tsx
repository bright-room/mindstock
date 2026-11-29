import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Typography from "@mui/material/Typography";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useState } from "react";
import { useOpenNotifications } from "../../app/AppShell";
import { useHouseholds } from "../household/activeHousehold";
import { canEditStock } from "../household/roles";
import { stockAlerts } from "../notification/alerts";
import { StockCard } from "./StockCard";
import { matchesQuery, soonestForecast } from "./stockLabels";
import { useStocks } from "./useStocks";

const VIEW_KEY = "mindstock.stock_view.v1";
type View = "list" | "grid";

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

function writeView(view: View): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // 保存できなくても画面上の選択は反映する
  }
}

type Props = {
  householdId: string;
  onOpenProduct: (productId: string) => void;
  onAddProduct: () => void;
  onOpenShopping: () => void;
};

export function StockHomePage({ householdId, onOpenProduct, onAddProduct, onOpenShopping }: Props) {
  const households = useHouseholds();
  const household = households.data?.find((h) => h.id === householdId);
  const stocks = useStocks(householdId);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(readView);

  const wide = useMediaQuery("(min-width:840px)");
  const openNotifications = useOpenNotifications();

  const items = stocks.data ?? [];
  const alerts = stockAlerts(items);
  const searching = query.trim() !== "";
  const shown = items.filter((stock) => matchesQuery(stock, query));
  const outCount = items.filter((s) => s.status === "out").length;
  const lowCount = items.filter((s) => s.status === "low").length;
  const wantCount = items.filter((s) => s.need === "wanted").length;
  const needCount = outCount + lowCount + wantCount;
  const soonest = soonestForecast(items);

  const changeView = (next: View | null) => {
    if (next === null) {
      return;
    }
    setView(next);
    writeView(next);
  };

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <header className="flex items-start justify-between gap-2">
        <div>
          <Typography variant="h5" component="h1">
            在庫
          </Typography>
          <Typography variant="body2">{household?.name}</Typography>
        </div>
        <div className="flex items-center gap-2">
          {!wide && (
            <Button aria-label="お知らせ" onClick={openNotifications}>
              <span className="relative">
                お知らせ
                {alerts.length > 0 && (
                  <span
                    data-testid="notification-dot"
                    aria-hidden
                    className="absolute -right-2 -top-1 h-2 w-2 rounded-full bg-red-600"
                  />
                )}
              </span>
            </Button>
          )}
          {household !== undefined && canEditStock(household.myRole) && (
            <Button variant="contained" onClick={onAddProduct}>
              商品を追加
            </Button>
          )}
        </div>
      </header>
      <TextField
        size="small"
        placeholder="在庫を検索"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {stocks.isPending ? (
        <CircularProgress className="self-center" />
      ) : stocks.isError ? (
        <div className="flex flex-col items-center gap-2 py-8">
          <Typography>在庫を読み込めませんでした</Typography>
          <Button variant="outlined" onClick={() => void stocks.refetch()}>
            再試行
          </Button>
        </div>
      ) : (
        <>
          {!searching && (
            <div className="rounded bg-gray-100 p-3">
              {needCount > 0 ? (
                <Button
                  className="w-full flex-col items-start normal-case"
                  color="inherit"
                  onClick={onOpenShopping}
                >
                  <Typography>{`${needCount}点 買い物リストにあります`}</Typography>
                  <Typography variant="body2">
                    {wantCount > 0
                      ? `切らし ${outCount} ・ そろそろ ${lowCount} ・ 自分で追加 ${wantCount}`
                      : `切らし ${outCount} ・ そろそろ ${lowCount}`}
                  </Typography>
                </Button>
              ) : (
                <>
                  <Typography>在庫はぜんぶ足りています</Typography>
                  <Typography variant="body2">いまのところ補充は不要です</Typography>
                </>
              )}
            </div>
          )}
          {soonest !== undefined && (
            <Typography variant="body2">
              {`${soonest.product.name} はあと約 ${soonest.forecastDays} 日で切れる予測です`}
            </Typography>
          )}
          <div className="flex items-center justify-between">
            <Typography variant="body2">
              {searching ? `${shown.length}件 見つかりました` : `すべて · ${items.length}点`}
            </Typography>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={view}
              onChange={(_, next) => changeView(next as View | null)}
            >
              <ToggleButton value="list">リスト</ToggleButton>
              <ToggleButton value="grid">グリッド</ToggleButton>
            </ToggleButtonGroup>
          </div>
          {items.length === 0 ? (
            <Typography className="py-8 text-center">在庫がまだありません</Typography>
          ) : shown.length === 0 ? (
            <Typography className="py-8 text-center">{`「${query.trim()}」に一致する在庫はありません`}</Typography>
          ) : (
            <div className={view === "grid" ? "grid grid-cols-2 gap-3" : "flex flex-col gap-2"}>
              {shown.map((stock) => (
                <StockCard
                  key={stock.product.id}
                  stock={stock}
                  grid={view === "grid"}
                  onOpen={() => onOpenProduct(stock.product.id)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </main>
  );
}
