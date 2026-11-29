import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemAvatar from "@mui/material/ListItemAvatar";
import ListItemText from "@mui/material/ListItemText";
import Typography from "@mui/material/Typography";
import { showNotice } from "../../app/notice";
import { useHouseholds } from "../household/activeHousehold";
import { canManageMaster } from "../household/roles";
import { useArchivedProducts, useUnarchiveProduct } from "./useProducts";

type Props = { householdId: string; onBack: () => void };

export function ArchivedPage({ householdId, onBack }: Props) {
  const households = useHouseholds();
  const household = households.data?.find((h) => h.id === householdId);
  const products = useArchivedProducts(householdId);
  const unarchive = useUnarchiveProduct(householdId);
  const items = products.data ?? [];
  // 復元はマスタ管理と同じく owner だけ(サーバの権限と同じ)
  const restorable = household !== undefined && canManageMaster(household.myRole);

  const restore = async (productId: string) => {
    try {
      await unarchive.mutateAsync(productId);
      showNotice("在庫に戻しました");
    } catch {
      showNotice("エラーが発生しました");
    }
  };

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <header>
        <Button onClick={onBack}>設定へ</Button>
        <Typography variant="h5" component="h1">
          アーカイブした商品
        </Typography>
        {products.isSuccess && household !== undefined && (
          <Typography variant="body2">{`${household.name} · ${items.length}件`}</Typography>
        )}
      </header>
      <Typography variant="body2">
        {restorable
          ? "いったん使うのをやめた商品。記録と設定はそのまま残っています。また必要になったら「在庫に戻す」。"
          : "いったん使うのをやめた商品。記録と設定はそのまま残っています。在庫に戻せるのはオーナーです。"}
      </Typography>
      {products.isPending ? (
        <CircularProgress className="self-center" />
      ) : products.isError ? (
        <div className="flex flex-col items-center gap-2 py-8">
          <Typography>読み込めませんでした</Typography>
          <Button variant="outlined" onClick={() => void products.refetch()}>
            再試行
          </Button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-8">
          <Typography>アーカイブした商品はありません</Typography>
          <Typography variant="body2">商品の設定からアーカイブすると、ここに集まります。</Typography>
        </div>
      ) : (
        <List>
          {items.map((product) => (
            <ListItem
              key={product.id}
              secondaryAction={
                restorable && (
                  <Button
                    disabled={unarchive.isPending}
                    onClick={() => void restore(product.id)}
                  >
                    在庫に戻す
                  </Button>
                )
              }
            >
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
                secondary={`単位: ${product.unit} · 最低 ${product.minimumStock}${product.unit}`}
              />
            </ListItem>
          ))}
        </List>
      )}
    </main>
  );
}
