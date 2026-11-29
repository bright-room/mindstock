import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { useActiveHousehold } from "../household/activeHousehold";
import { ProductSettingsDialog } from "./ProductSettingsDialog";
import { useProducts, type Product } from "./useProducts";

type Props = { onBack: () => void; onAddProduct: () => void };

export function ProductMasterPage({ onBack, onAddProduct }: Props) {
  const { active } = useActiveHousehold();
  const products = useProducts(active?.id ?? "");
  const [selected, setSelected] = useState<Product | null>(null);

  if (active === null) {
    return null;
  }
  const items = products.data ?? [];

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <header className="flex items-start justify-between gap-2">
        <div>
          <Button onClick={onBack}>ホームへ</Button>
          <Typography variant="h5" component="h1">
            商品マスタ
          </Typography>
          <Typography variant="body2">
            {active.name} · {items.length}品目
          </Typography>
        </div>
        <Button variant="contained" onClick={onAddProduct}>
          商品を追加
        </Button>
      </header>
      <Typography variant="body2">各商品の単位と最低在庫を設定できます。タップして編集。</Typography>
      {products.isPending ? (
        <CircularProgress className="self-center" />
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-8">
          <Typography>まだ商品がありません</Typography>
          <Typography variant="body2">
            「商品を追加」から大元のマスタを選んで採用しましょう。
          </Typography>
        </div>
      ) : (
        <List>
          {items.map((product) => (
            <ListItemButton key={product.id} onClick={() => setSelected(product)}>
              <ListItemText
                primary={product.name}
                secondary={`単位: ${product.unit} · 最低在庫 ${product.minimumStock}${product.unit}`}
              />
            </ListItemButton>
          ))}
        </List>
      )}
      {/* 開いたまま世帯を切り替えたら、前の世帯の商品のダイアログは出さない */}
      {selected !== null && selected.householdId === active.id && (
        <ProductSettingsDialog
          open
          product={selected}
          householdId={active.id}
          onClose={() => setSelected(null)}
        />
      )}
    </main>
  );
}
