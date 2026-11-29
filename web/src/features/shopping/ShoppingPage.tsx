import { useQueryClient } from "@tanstack/react-query";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { useHouseholds } from "../household/activeHousehold";
import { canEditStock } from "../household/roles";
import { MoveSheet } from "../stock/MoveSheet";
import { forecastLabel, statusLabel, type Stock } from "../stock/stockLabels";
import { useSetWanted, useStocks } from "../stock/useStocks";
import { AddToListSheet } from "./AddToListSheet";
import { shortageOf, splitShopping } from "./shopping";

type Props = {
  householdId: string;
  onOpenProduct: (productId: string) => void;
};

export function ShoppingPage({ householdId, onOpenProduct }: Props) {
  const households = useHouseholds();
  const household = households.data?.find((h) => h.id === householdId);
  const editable = household !== undefined && canEditStock(household.myRole);
  const stocks = useStocks(householdId);
  const setWanted = useSetWanted(householdId);
  const queryClient = useQueryClient();
  // 完了の印は一時的なもの(保存しない・再マウントで消える)
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [adding, setAdding] = useState(false);
  const [replenishing, setReplenishing] = useState<Stock | null>(null);

  const { auto, manual } = splitShopping(stocks.data ?? []);
  const total = auto.length + manual.length;
  const done = [...auto, ...manual].filter((s) => checked[s.product.id] === true).length;

  const remove = async (stock: Stock) => {
    try {
      await setWanted.mutateAsync({ productId: stock.product.id, wanted: false });
      showNotice("買い物リストから外しました");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        showNotice("この商品はアーカイブされています");
        void queryClient.invalidateQueries({ queryKey: ["stocks", householdId] });
        return;
      }
      showNotice("保存できませんでした");
    }
  };

  const row = (stock: Stock, isManual: boolean) => {
    const id = stock.product.id;
    const isChecked = checked[id] === true;
    return (
      <li
        key={id}
        className={`flex items-center gap-2 rounded bg-gray-100 p-2 ${isChecked ? "opacity-50" : ""}`}
      >
        <Checkbox
          checked={isChecked}
          onChange={() => setChecked((prev) => ({ ...prev, [id]: !isChecked }))}
          slotProps={{ input: { "aria-label": stock.product.name } }}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Button
            className="justify-start self-start"
            color="inherit"
            onClick={() => onOpenProduct(id)}
          >
            {stock.product.name}
          </Button>
          <div className="flex flex-wrap items-center gap-2 px-2">
            {isManual ? (
              <>
                <Chip size="small" label="自分で追加" />
                <Typography variant="body2">{`在庫 ${stock.quantity}${stock.product.unit}`}</Typography>
              </>
            ) : (
              <>
                <Typography variant="body2">
                  {`${statusLabel(stock.status)} · 目安 ${shortageOf(stock)}${stock.product.unit}`}
                </Typography>
                {stock.forecastDays !== undefined && (
                  <Typography variant="body2">{forecastLabel(stock.forecastDays)}</Typography>
                )}
              </>
            )}
          </div>
        </div>
        {editable && (
          <div className="flex items-center gap-1">
            {isManual && (
              <Button size="small" onClick={() => void remove(stock)}>
                リストから外す
              </Button>
            )}
            <Button size="small" variant="outlined" onClick={() => setReplenishing(stock)}>
              補充
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <header>
        <Typography variant="h5" component="h1">
          買い物リスト
        </Typography>
        <Typography variant="body2">在庫が少ない商品と、自分で追加した商品</Typography>
      </header>
      {editable && (
        <Button variant="outlined" className="justify-start" onClick={() => setAdding(true)}>
          <span className="flex flex-col items-start">
            <span>在庫から探して追加</span>
            <Typography variant="body2" component="span">
              在庫はあるけど買い足したい商品を選ぶ
            </Typography>
          </span>
        </Button>
      )}
      {stocks.isPending ? (
        <CircularProgress className="self-center" />
      ) : stocks.isError ? (
        <div className="flex flex-col items-center gap-2 py-8">
          <Typography>在庫を読み込めませんでした</Typography>
          <Button variant="outlined" onClick={() => void stocks.refetch()}>
            再試行
          </Button>
        </div>
      ) : total === 0 ? (
        <div className="flex flex-col items-center gap-1 py-8 text-center">
          <Typography>買うものはありません</Typography>
          <Typography variant="body2">
            在庫はぜんぶ足りています。買い足したい物は上から追加できます。
          </Typography>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <Typography>{`あと ${total - done} 点で買い物完了`}</Typography>
            <Typography variant="body2">{`${done}/${total}`}</Typography>
          </div>
          {auto.length > 0 && (
            <section className="flex flex-col gap-2">
              {manual.length > 0 && (
                <Typography variant="subtitle2" component="h2">
                  在庫が少ない
                </Typography>
              )}
              <ul className="flex flex-col gap-2">{auto.map((s) => row(s, false))}</ul>
            </section>
          )}
          {manual.length > 0 && (
            <section className="flex flex-col gap-2">
              <Typography variant="subtitle2" component="h2">
                自分で追加
              </Typography>
              <ul className="flex flex-col gap-2">{manual.map((s) => row(s, true))}</ul>
            </section>
          )}
        </>
      )}
      {editable && (
        <AddToListSheet
          open={adding}
          householdId={householdId}
          stocks={stocks.data ?? []}
          onClose={() => setAdding(false)}
        />
      )}
      {replenishing !== null && (
        <MoveSheet
          open
          mode="replenish"
          stock={replenishing}
          householdId={householdId}
          hideDate
          onClose={() => setReplenishing(null)}
        />
      )}
    </main>
  );
}
