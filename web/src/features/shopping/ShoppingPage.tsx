import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { Checkbox } from "../../ui/Checkbox";
import { EmptyState } from "../../ui/EmptyState";
import { ErrorState } from "../../ui/ErrorState";
import { PageHeader } from "../../ui/PageHeader";
import { Spinner } from "../../ui/Spinner";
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
        className={`flex items-center gap-3 rounded-row bg-surface px-4 py-3 ${isChecked ? "opacity-50" : ""}`}
      >
        <Checkbox
          hideLabel
          label={stock.product.name}
          checked={isChecked}
          onCheckedChange={() => setChecked((prev) => ({ ...prev, [id]: !isChecked }))}
        />
        <div className="flex min-w-0 flex-1 flex-col items-start">
          <button
            type="button"
            onClick={() => onOpenProduct(id)}
            className="min-h-11 rounded-sm text-left text-base font-bold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
          >
            {stock.product.name}
          </button>
          <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-ink-sub">
            {isManual ? (
              <>
                <span className="whitespace-nowrap rounded-full bg-tint px-2 py-0.5 text-[11px] font-bold text-ink">
                  自分で追加
                </span>
                <span>{`在庫 ${stock.quantity}${stock.product.unit}`}</span>
              </>
            ) : (
              <>
                <span>{`${statusLabel(stock.status)} · 目安 ${shortageOf(stock)}${stock.product.unit}`}</span>
                {stock.forecastDays !== undefined && <span>{forecastLabel(stock.forecastDays)}</span>}
              </>
            )}
          </div>
        </div>
        {editable && (
          <div className="flex shrink-0 items-center gap-1">
            {isManual && (
              <Button variant="ghost" size="sm" onClick={() => void remove(stock)}>
                リストから外す
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => setReplenishing(stock)}>
              補充
            </Button>
          </div>
        )}
      </li>
    );
  };

  return (
    <main>
      <PageHeader title="買い物リスト">
        <p className="m-0 text-[13px] text-band-sub">在庫が少ない商品と、自分で追加した商品</p>
      </PageHeader>
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-5 pb-6 pt-4">
        {editable && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex w-full flex-col items-start rounded-row border-2 border-dashed border-primary px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
          >
            <span className="text-base font-bold text-ink">在庫から探して追加</span>
            <span className="text-[13px] text-ink-sub">在庫はあるけど買い足したい商品を選ぶ</span>
          </button>
        )}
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
        ) : total === 0 ? (
          <EmptyState
            title="買うものはありません"
            description="在庫はぜんぶ足りています。買い足したい物は上から追加できます。"
          />
        ) : (
          <>
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-ink">{`あと ${total - done} 点で買い物完了`}</span>
              <span className="text-[13px] text-ink-sub">{`${done}/${total}`}</span>
            </div>
            {auto.length > 0 && (
              <section className="flex flex-col gap-2">
                {manual.length > 0 && (
                  <h2 className="m-0 px-1 text-[13px] font-bold text-ink-sub">在庫が少ない</h2>
                )}
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {auto.map((s) => row(s, false))}
                </ul>
              </section>
            )}
            {manual.length > 0 && (
              <section className="flex flex-col gap-2">
                <h2 className="m-0 px-1 text-[13px] font-bold text-ink-sub">自分で追加</h2>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {manual.map((s) => row(s, true))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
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
