import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { SearchField } from "../../ui/SearchField";
import { Sheet } from "../../ui/Sheet";
import { matchesQuery, type Stock } from "../stock/stockLabels";
import { useSetWanted } from "../stock/useStocks";

type Props = {
  open: boolean;
  householdId: string;
  stocks: Stock[];
  onClose: () => void;
};

export function AddToListSheet({ open, householdId, stocks, onClose }: Props) {
  const setWanted = useSetWanted(householdId);
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  // 在庫の再取得で候補から消えるまでの局所状態
  const [added, setAdded] = useState<Record<string, boolean>>({});

  const candidates = stocks.filter((s) => s.need === "none");
  const shown = candidates.filter((s) => matchesQuery(s, query));

  const add = async (stock: Stock) => {
    try {
      await setWanted.mutateAsync({ productId: stock.product.id, wanted: true });
      setAdded((prev) => ({ ...prev, [stock.product.id]: true }));
      showNotice("買い物リストに追加しました");
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        showNotice("この商品はアーカイブされています");
        void queryClient.invalidateQueries({ queryKey: ["stocks", householdId] });
        return;
      }
      showNotice("保存できませんでした");
    }
  };

  // 開き直したときに前回の検索語・追加済み表示を持ち越さない
  const close = () => {
    setQuery("");
    setAdded({});
    onClose();
  };

  return (
    <Sheet open={open} onClose={close} title="在庫から追加">
      <div className="flex flex-col gap-4">
        <SearchField value={query} onChange={setQuery} placeholder="在庫の商品名で検索" />
        {candidates.length === 0 ? (
          <p className="m-0 text-sm text-ink-sub">すべての在庫がすでに買い物リストにあります。</p>
        ) : shown.length === 0 ? (
          <p className="m-0 text-sm text-ink-sub">該当する在庫がありません。</p>
        ) : (
          <ul className="m-0 flex max-h-80 list-none flex-col gap-2 overflow-y-auto p-0">
            {shown.map((stock) => {
              const done = added[stock.product.id] === true;
              return (
                <li
                  key={stock.product.id}
                  className="flex items-center justify-between gap-3 rounded-row bg-ground px-4 py-3"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="text-base font-bold text-ink">{stock.product.name}</span>
                    <span className="text-[13px] text-ink-sub">{`在庫 ${stock.quantity}${stock.product.unit}`}</span>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={done || setWanted.isPending}
                    onClick={() => void add(stock)}
                  >
                    {done ? "追加済み" : "追加"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <Button variant="secondary" onClick={close}>
          閉じる
        </Button>
      </div>
    </Sheet>
  );
}
