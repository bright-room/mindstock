import { Bell, Plus } from "lucide-react";
import { useState } from "react";
import { useOpenHouseholdSwitcher, useOpenNotifications } from "../../app/AppShell";
import { EmptyState } from "../../ui/EmptyState";
import { ErrorState } from "../../ui/ErrorState";
import { IconButton } from "../../ui/IconButton";
import { PageHeader } from "../../ui/PageHeader";
import { SearchField } from "../../ui/SearchField";
import { Spinner } from "../../ui/Spinner";
import { StockRow } from "../../ui/StockRow";
import { StockTile } from "../../ui/StockTile";
import { SummaryCard } from "../../ui/SummaryCard";
import { useWide } from "../../ui/useWide";
import { ViewToggle } from "../../ui/ViewToggle";
import { useHouseholds } from "../household/activeHousehold";
import { canEditStock } from "../household/roles";
import { stockAlerts } from "../notification/alerts";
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

  const wide = useWide();
  const openNotifications = useOpenNotifications();
  const openSwitcher = useOpenHouseholdSwitcher();

  const items = stocks.data ?? [];
  const alerts = stockAlerts(items);
  const searching = query.trim() !== "";
  const shown = items.filter((stock) => matchesQuery(stock, query));
  const outCount = items.filter((s) => s.status === "out").length;
  const lowCount = items.filter((s) => s.status === "low").length;
  const wantCount = items.filter((s) => s.need === "wanted").length;
  const needCount = outCount + lowCount + wantCount;
  const soonest = soonestForecast(items);

  const changeView = (next: View) => {
    setView(next);
    writeView(next);
  };

  return (
    <main>
      <PageHeader
        title="在庫"
        household={
          !wide && household !== undefined
            ? { name: household.name, onClick: openSwitcher }
            : undefined
        }
        actions={
          <>
            {!wide && (
              <IconButton
                tone="onBand"
                label="お知らせ"
                className="relative"
                onClick={openNotifications}
              >
                <Bell aria-hidden="true" className="size-[22px]" />
                {alerts.length > 0 && (
                  <span
                    data-testid="notification-dot"
                    aria-hidden="true"
                    className="absolute right-2.5 top-[9px] size-[9px] rounded-full bg-dot"
                  />
                )}
              </IconButton>
            )}
            {household !== undefined && canEditStock(household.myRole) && (
              <IconButton tone="inverse" label="商品を追加" onClick={onAddProduct}>
                <Plus aria-hidden="true" className="size-[22px]" strokeWidth={2.6} />
              </IconButton>
            )}
          </>
        }
      >
        {stocks.isSuccess && !searching && (
          <SummaryCard
            needCount={needCount}
            outCount={outCount}
            lowCount={lowCount}
            wantCount={wantCount}
            onClick={onOpenShopping}
          />
        )}
      </PageHeader>
      <div className="mx-auto flex max-w-xl flex-col gap-3.5 px-5 pt-4">
        <SearchField value={query} onChange={setQuery} placeholder="在庫を検索" />
        {stocks.isPending ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : stocks.isError ? (
          <ErrorState
            message="在庫を読み込めませんでした"
            onRetry={() => void stocks.refetch()}
            retrying={stocks.isRefetching}
          />
        ) : (
          <>
            {soonest !== undefined && (
              <p className="m-0 text-sm text-ink-sub">
                {`${soonest.product.name} はあと約 ${soonest.forecastDays} 日で切れる予測です`}
              </p>
            )}
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">
                {searching ? `${shown.length}件 見つかりました` : `すべて · ${items.length}点`}
              </span>
              <ViewToggle value={view} onChange={changeView} />
            </div>
            {items.length === 0 ? (
              <EmptyState title="在庫がまだありません" />
            ) : shown.length === 0 ? (
              <EmptyState title={`「${query.trim()}」に一致する在庫はありません`} />
            ) : (
              <div
                className={
                  view === "grid" ? "grid grid-cols-2 gap-3" : "flex flex-col gap-2"
                }
              >
                {shown.map((stock) =>
                  view === "grid" ? (
                    <StockTile
                      key={stock.product.id}
                      stock={stock}
                      onOpen={() => onOpenProduct(stock.product.id)}
                    />
                  ) : (
                    <StockRow
                      key={stock.product.id}
                      stock={stock}
                      onOpen={() => onOpenProduct(stock.product.id)}
                    />
                  ),
                )}
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
