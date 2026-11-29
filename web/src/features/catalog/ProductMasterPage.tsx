import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import List from "@mui/material/List";
import ListItemAvatar from "@mui/material/ListItemAvatar";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useActiveHousehold } from "../household/activeHousehold";
import { ProductSettingsDialog } from "./ProductSettingsDialog";
import { useStocks } from "../stock/useStocks";

type Props = { onBack: () => void; onAddProduct: () => void };

export function ProductMasterPage({ onBack, onAddProduct }: Props) {
  const { active } = useActiveHousehold();
  const stocks = useStocks(active?.id ?? "");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (active === null) {
    return null;
  }
  const items = stocks.data ?? [];
  // 画像の更新などで一覧キャッシュが差し替わるので、選択は ID で持ち最新の在庫を引く。
  // 開いたまま世帯を切り替えたら、前の世帯の商品は一覧に無いのでダイアログも出ない
  const selected = items.find((stock) => stock.product.id === selectedId);

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <header className="flex items-start justify-between gap-2">
        <div>
          <Button onClick={onBack}>ホームへ</Button>
          <Typography variant="h5" component="h1">
            商品マスタ
          </Typography>
          <Typography variant="body2">
            {stocks.isSuccess ? `${active.name} · ${items.length}品目` : active.name}
          </Typography>
        </div>
        <Button variant="contained" onClick={onAddProduct}>
          商品を追加
        </Button>
      </header>
      <Typography variant="body2">各商品の単位と最低在庫を設定できます。タップして編集。</Typography>
      {stocks.isPending ? (
        <CircularProgress className="self-center" />
      ) : stocks.isError ? (
        <div className="flex flex-col items-center gap-2 py-8">
          <Typography>読み込めませんでした</Typography>
          <Button variant="outlined" onClick={() => void stocks.refetch()}>
            再試行
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-8">
          <Typography>まだ商品がありません</Typography>
          <Typography variant="body2">
            「商品を追加」から大元のマスタを選んで採用しましょう。
          </Typography>
        </div>
      ) : (
        <List>
          {items.map(({ product, quantity }) => (
            <ListItemButton key={product.id} onClick={() => setSelectedId(product.id)}>
              <ListItemAvatar>
                {product.imageUrl !== undefined ? (
                  <img
                    src={product.imageUrl}
                    alt={`${product.name}の画像`}
                    className="size-10 rounded object-cover"
                  />
                ) : (
                  <div
                    aria-hidden
                    className="flex size-10 items-center justify-center rounded bg-gray-100"
                  >
                    {product.name.slice(0, 1)}
                  </div>
                )}
              </ListItemAvatar>
              <ListItemText
                primary={product.name}
                secondary={`単位: ${product.unit} · 在庫 ${quantity}${product.unit}`}
              />
            </ListItemButton>
          ))}
        </List>
      )}
      {/* 開いたまま世帯を切り替えたら、前の世帯の商品のダイアログは出さない */}
      {selected !== undefined && (
        <ProductSettingsDialog
          open
          product={selected.product}
          quantity={selected.quantity}
          householdId={active.id}
          onClose={() => setSelectedId(null)}
        />
      )}
    </main>
  );
}
