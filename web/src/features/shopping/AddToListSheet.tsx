import Button from "@mui/material/Button";
import Drawer from "@mui/material/Drawer";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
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
      showNotice(
        error instanceof ApiError && error.status === 409
          ? "この商品はアーカイブされています"
          : "保存できませんでした",
      );
    }
  };

  return (
    <Drawer anchor="bottom" open={open} onClose={onClose}>
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4">
        <Typography variant="h6" component="h2">
          在庫から追加
        </Typography>
        <TextField
          size="small"
          placeholder="在庫の商品名で検索"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {candidates.length === 0 ? (
          <Typography>すべての在庫がすでに買い物リストにあります。</Typography>
        ) : shown.length === 0 ? (
          <Typography>該当する在庫がありません。</Typography>
        ) : (
          <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            {shown.map((stock) => {
              const done = added[stock.product.id] === true;
              return (
                <li key={stock.product.id} className="flex items-center justify-between gap-2">
                  <div>
                    <Typography>{stock.product.name}</Typography>
                    <Typography variant="body2">{`在庫 ${stock.quantity}${stock.product.unit}`}</Typography>
                  </div>
                  <Button
                    variant="outlined"
                    size="small"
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
        <Button onClick={onClose}>閉じる</Button>
      </div>
    </Drawer>
  );
}
