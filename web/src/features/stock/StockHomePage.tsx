import { Bell, Plus, ScanBarcode } from "lucide-react";
import { useState } from "react";
import { useOpenHouseholdSwitcher, useOpenNotifications } from "../../app/AppShell";
import { showNotice } from "../../app/notice";
import { EmptyState } from "../../ui/EmptyState";
import { ErrorState } from "../../ui/ErrorState";
import { IconButton } from "../../ui/IconButton";
import { PageHeader } from "../../ui/PageHeader";
import { SearchField } from "../../ui/SearchField";
import { Spinner } from "../../ui/Spinner";
import { StockRow } from "../../ui/StockRow";
import { StockTile } from "../../ui/StockTile";
import { SummaryCard } from "../../ui/SummaryCard";
import { ViewToggle } from "../../ui/ViewToggle";
import { ScanDialog } from "../barcode/ScanDialog";
import { useHouseholds } from "../household/activeHousehold";
import { canEditStock } from "../household/roles";
import { stockAlerts } from "../notification/alerts";
import { MoveSheet } from "./MoveSheet";
import { ScanResultSheet } from "./ScanResultSheet";
import { findStockByJan, matchesQuery, soonestForecast } from "./stockLabels";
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
  onScanUnknown: (jan: string) => void;
};

export function StockHomePage({
  householdId,
  onOpenProduct,
  onAddProduct,
  onOpenShopping,
  onScanUnknown,
}: Props) {
  const households = useHouseholds();
  const household = households.data?.find((h) => h.id === householdId);
  const stocks = useStocks(householdId);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>(readView);
  const [scanning, setScanning] = useState(false);
  // 在庫の数量が更新されても追従するよう、スナップショットではなく商品 ID を持つ
  const [scannedId, setScannedId] = useState<string | null>(null);
  const [moveMode, setMoveMode] = useState<"replenish" | "consume" | null>(null);

  const openNotifications = useOpenNotifications();
  const openSwitcher = useOpenHouseholdSwitcher();

  const items = stocks.data ?? [];
  // 取り直しに失敗したら、直前のデータでお知らせの赤い点を出し続けない。
  const alerts = stocks.isError ? [] : stockAlerts(items);
  const searching = query.trim() !== "";
  const shown = items.filter((stock) => matchesQuery(stock, query));
  const outCount = items.filter((s) => s.status === "out").length;
  const lowCount = items.filter((s) => s.status === "low").length;
  const wantCount = items.filter((s) => s.need === "wanted").length;
  const needCount = outCount + lowCount + wantCount;
  const soonest = soonestForecast(items);

  const canEdit = household !== undefined && canEditStock(household.myRole);
  const scanned = items.find((s) => s.product.id === scannedId) ?? null;
  // 読み取った商品が一覧から消えたら、開きかけの状態を残さない
  if (scannedId !== null && scanned === null) {
    setScannedId(null);
    setMoveMode(null);
  }

  const onDetected = (jan: string) => {
    setScanning(false);
    setMoveMode(null);
    const found = findStockByJan(items, jan);
    if (found !== undefined) {
      setScannedId(found.product.id);
    } else if (canEdit) {
      onScanUnknown(jan);
    } else {
      showNotice("この世帯に見つかりませんでした");
    }
  };

  const changeView = (next: View) => {
    setView(next);
    writeView(next);
  };

  return (
    <main>
      <PageHeader
        title="在庫"
        household={
          household !== undefined
            ? { name: household.name, onClick: openSwitcher }
            : undefined
        }
        actions={
          <>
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
            {canEdit && (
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
        <div className="flex gap-2">
          <div className="flex-1">
            <SearchField value={query} onChange={setQuery} placeholder="在庫を検索" />
          </div>
          <IconButton
            tone="surface"
            label="バーコードを読み取る"
            disabled={!stocks.isSuccess}
            onClick={() => setScanning(true)}
          >
            <ScanBarcode aria-hidden="true" className="size-[22px]" />
          </IconButton>
        </div>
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
      <ScanDialog open={scanning} onClose={() => setScanning(false)} onDetected={onDetected} />
      <ScanResultSheet
        stock={moveMode === null ? scanned : null}
        canEdit={canEdit}
        onClose={() => setScannedId(null)}
        onMove={setMoveMode}
        onOpenProduct={onOpenProduct}
      />
      {scanned !== null && moveMode !== null && (
        <MoveSheet
          open
          mode={moveMode}
          stock={scanned}
          householdId={householdId}
          onClose={() => {
            setMoveMode(null);
            setScannedId(null);
          }}
        />
      )}
    </main>
  );
}
