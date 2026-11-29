import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { ProductSettingsDialog } from "../catalog/ProductSettingsDialog";
import { useHouseholds } from "../household/activeHousehold";
import { canEditStock, canManageMaster } from "../household/roles";
import { CorrectDialog } from "./CorrectDialog";
import { MoveSheet } from "./MoveSheet";
import { forecastLabel, relativeTime, statusLabel } from "./stockLabels";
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
    <li className="flex flex-col gap-1 border-b border-gray-200 py-3">
      <div className="flex items-center gap-2">
        <Typography component="span">{consumption ? "消費" : "補充"}</Typography>
        <Typography component="span">{`${sign}${movement.effectiveQuantity}${unit}`}</Typography>
        {movement.correction !== undefined && (
          <>
            <Typography component="s" variant="body2">{`${movement.quantity}${unit}`}</Typography>
            <Chip size="small" label="訂正済" />
          </>
        )}
        {canCorrect && (
          <Button size="small" className="ml-auto" onClick={onCorrect}>
            訂正
          </Button>
        )}
      </div>
      <Typography variant="caption">
        {`${movement.actor.displayName} · ${relativeTime(new Date(movement.occurredAt), now)}`}
      </Typography>
      {movement.note !== "" && <Typography variant="body2">{movement.note}</Typography>}
      {movement.correction !== undefined && (
        <Typography variant="body2">{`訂正理由: ${movement.correction.reason}`}</Typography>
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
        <CircularProgress />
      </main>
    );
  }
  if (stocks.isError) {
    return (
      <main className="mx-auto flex max-w-xl flex-col items-center gap-2 p-4">
        <Typography>読み込めませんでした</Typography>
        <Button variant="outlined" onClick={() => void stocks.refetch()}>
          再試行
        </Button>
        <Button onClick={onBack}>戻る</Button>
      </main>
    );
  }
  if (stock === undefined) {
    return (
      <main className="mx-auto flex max-w-xl flex-col items-center gap-2 p-4">
        <Typography>商品が見つかりませんでした</Typography>
        <Button onClick={onBack}>戻る</Button>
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
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <header className="flex items-center gap-2">
        <Button onClick={onBack}>戻る</Button>
        <Typography variant="h5" component="h1" className="min-w-0 flex-1" noWrap>
          {product.name}
        </Typography>
        {manageable && (
          <Button onClick={() => setSettingsOpen(true)}>商品の設定</Button>
        )}
      </header>
      <section className="flex items-center gap-3">
        {product.imageUrl !== undefined ? (
          <img
            src={product.imageUrl}
            alt={`${product.name}の画像`}
            className="size-20 shrink-0 rounded object-cover"
          />
        ) : (
          <div
            aria-hidden
            className="flex size-20 shrink-0 items-center justify-center rounded bg-gray-100"
          >
            {product.name.slice(0, 1)}
          </div>
        )}
        <div className="flex flex-col gap-1">
          <Typography variant="h4" component="p">{`${stock.quantity}${product.unit}`}</Typography>
          <div className="flex items-center gap-1">
            <Chip size="small" label={statusLabel(stock.status)} />
            {stock.forecastDays !== undefined && (
              <Typography variant="caption">{`· ${forecastLabel(stock.forecastDays)}`}</Typography>
            )}
          </div>
          <Typography variant="body2">{`最低在庫 ${product.minimumStock}${product.unit}`}</Typography>
        </div>
      </section>
      {editable && (
        <div className="flex gap-2">
          <Button variant="contained" onClick={() => setSheetMode("replenish")}>
            補充
          </Button>
          <Button variant="outlined" onClick={() => setSheetMode("consume")}>
            消費
          </Button>
        </div>
      )}
      {stock.need === "shortage" ? (
        <Typography variant="body2">在庫が少ないため、買い物リストに表示中です</Typography>
      ) : (
        editable && (
          <Button
            variant="outlined"
            className="self-start"
            disabled={setWanted.isPending}
            onClick={() => void toggleWanted(stock.need !== "wanted")}
          >
            {stock.need === "wanted" ? "買い物リストから外す" : "買い物リストに入れる"}
          </Button>
        )
      )}
      <section>
        <Typography variant="h6" component="h2">
          履歴
        </Typography>
        {movements.isPending ? (
          <CircularProgress className="self-center" />
        ) : movements.isError ? (
          <div className="flex flex-col items-center gap-2 py-4">
            <Typography>読み込めませんでした</Typography>
            <Button variant="outlined" onClick={() => void movements.refetch()}>
              再試行
            </Button>
          </div>
        ) : movements.data.length === 0 ? (
          <Typography variant="body2">まだ履歴がありません</Typography>
        ) : (
          <ul>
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
