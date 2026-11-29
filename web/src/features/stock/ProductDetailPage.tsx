import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { ErrorState } from "../../ui/ErrorState";
import { EmptyState } from "../../ui/EmptyState";
import { PageHeader } from "../../ui/PageHeader";
import { Spinner } from "../../ui/Spinner";
import { StatusChip } from "../../ui/StatusChip";
import { Thumbnail } from "../../ui/Thumbnail";
import { ProductSettingsDialog } from "../catalog/ProductSettingsDialog";
import { useHouseholds } from "../household/activeHousehold";
import { canEditStock, canManageMaster } from "../household/roles";
import { CorrectDialog } from "./CorrectDialog";
import { MoveSheet } from "./MoveSheet";
import { forecastLabel, relativeTime } from "./stockLabels";
import { useMovements, useSetWanted, useStocks, type Movement } from "./useStocks";

type Props = { householdId: string; productId: string; onBack: () => void };

function MovementRow({
  movement,
  unit,
  canCorrect,
  onCorrect,
  now,
}: {
  movement: Movement;
  unit: string;
  canCorrect: boolean;
  onCorrect: () => void;
  now: Date;
}) {
  const consumption = movement.kind === "consumption";
  const sign = consumption ? "−" : "+";
  return (
    <li className="flex flex-col gap-1 rounded-row bg-surface px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="font-bold">{consumption ? "消費" : "補充"}</span>
        <span className="font-bold">{`${sign}${movement.effectiveQuantity}${unit}`}</span>
        {movement.correction !== undefined && (
          <>
            <s className="text-sm text-ink-sub">{`${movement.quantity}${unit}`}</s>
            <span className="rounded-full bg-tint px-2 py-0.5 text-[11px] font-extrabold text-primary-ink">
              訂正済
            </span>
          </>
        )}
        {canCorrect && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={onCorrect}>
            訂正
          </Button>
        )}
      </div>
      <p className="m-0 text-xs text-ink-sub">
        {`${movement.actor.displayName} · ${relativeTime(new Date(movement.occurredAt), now)}`}
      </p>
      {movement.note !== "" && <p className="m-0 text-sm">{movement.note}</p>}
      {movement.correction !== undefined && (
        <p className="m-0 text-sm text-ink-sub">{`訂正理由: ${movement.correction.reason}`}</p>
      )}
    </li>
  );
}

export function ProductDetailPage({ householdId, productId, onBack }: Props) {
  const households = useHouseholds();
  const role = households.data?.find((h) => h.id === householdId)?.myRole;
  const stocks = useStocks(householdId);
  const movements = useMovements(householdId, productId);
  const setWanted = useSetWanted(householdId);
  const queryClient = useQueryClient();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<"replenish" | "consume" | null>(null);
  const [correcting, setCorrecting] = useState<Movement | null>(null);

  // 設定の更新で一覧キャッシュが差し替わるので、商品は常に最新の一覧から引く
  const stock = stocks.data?.find((s) => s.product.id === productId);

  if (stocks.isPending) {
    return (
      <main className="mx-auto flex max-w-xl justify-center p-4">
        <Spinner />
      </main>
    );
  }
  if (stocks.isError) {
    return (
      <main>
        <PageHeader title="商品" onBack={onBack} />
        <div className="mx-auto max-w-xl px-5">
          <ErrorState
            message="読み込めませんでした"
            onRetry={() => void stocks.refetch()}
            retrying={stocks.isRefetching}
          />
        </div>
      </main>
    );
  }
  if (stock === undefined) {
    return (
      <main>
        <PageHeader title="商品" onBack={onBack} />
        <div className="mx-auto max-w-xl px-5">
          <EmptyState title="商品が見つかりませんでした" />
        </div>
      </main>
    );
  }

  const toggleWanted = async (wanted: boolean) => {
    try {
      await setWanted.mutateAsync({ productId, wanted });
      showNotice(wanted ? "買い物リストに追加しました" : "買い物リストから外しました");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        showNotice("この商品はアーカイブされています");
        void queryClient.invalidateQueries({ queryKey: ["stocks", householdId] });
        return;
      }
      showNotice("保存できませんでした");
    }
  };

  const { product } = stock;
  const editable = role !== undefined && canEditStock(role);
  const manageable = role !== undefined && canManageMaster(role);
  const now = new Date();

  return (
    <main>
      <PageHeader
        title={product.name}
        onBack={onBack}
        actions={
          manageable && (
            <Button variant="secondary" size="sm" onClick={() => setSettingsOpen(true)}>
              商品の設定
            </Button>
          )
        }
      >
        <div className="flex items-center gap-4">
          <Thumbnail name={product.name} imageUrl={product.imageUrl} size={48} />
          <div className="flex flex-col gap-1">
            <p className="m-0 text-[40px] font-extrabold leading-none">{`${stock.quantity}${product.unit}`}</p>
            <div className="flex items-center gap-2">
              <StatusChip status={stock.status} />
              {stock.forecastDays !== undefined && (
                <span className="text-sm text-band-sub">{`· ${forecastLabel(stock.forecastDays)}`}</span>
              )}
            </div>
            <p className="m-0 text-sm text-band-sub">{`最低在庫 ${product.minimumStock}${product.unit}`}</p>
          </div>
        </div>
      </PageHeader>
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-5 pt-4 pb-8">
        {editable && (
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => setSheetMode("replenish")}>
              補充
            </Button>
            <Button variant="secondary" className="flex-1" onClick={() => setSheetMode("consume")}>
              消費
            </Button>
          </div>
        )}
        {stock.need === "shortage" ? (
          <p className="m-0 text-sm text-ink-sub">在庫が少ないため、買い物リストに表示中です</p>
        ) : (
          editable && (
            <Button
              variant="secondary"
              className="self-start"
              disabled={setWanted.isPending}
              onClick={() => void toggleWanted(stock.need !== "wanted")}
            >
              {stock.need === "wanted" ? "買い物リストから外す" : "買い物リストに入れる"}
            </Button>
          )
        )}
        <section className="flex flex-col gap-2">
          <h2 className="m-0 text-lg font-bold">履歴</h2>
          {movements.isPending ? (
            <div className="flex justify-center py-4">
              <Spinner />
            </div>
          ) : movements.isError ? (
            <ErrorState
              message="読み込めませんでした"
              onRetry={() => void movements.refetch()}
              retrying={movements.isRefetching}
            />
          ) : movements.data.length === 0 ? (
            <p className="m-0 text-sm text-ink-sub">まだ履歴がありません</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {movements.data.map((movement) => (
                <MovementRow
                  key={movement.id}
                  movement={movement}
                  unit={product.unit}
                  canCorrect={editable}
                  onCorrect={() => setCorrecting(movement)}
                  now={now}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
      {sheetMode !== null && (
        <MoveSheet
          open
          mode={sheetMode}
          stock={stock}
          householdId={householdId}
          onClose={() => setSheetMode(null)}
        />
      )}
      {correcting !== null && (
        <CorrectDialog
          open
          movement={correcting}
          householdId={householdId}
          productId={productId}
          onClose={() => setCorrecting(null)}
        />
      )}
      {settingsOpen && (
        <ProductSettingsDialog
          open
          product={product}
          quantity={stock.quantity}
          householdId={householdId}
          onClose={() => setSettingsOpen(false)}
          onArchived={onBack}
        />
      )}
    </main>
  );
}
