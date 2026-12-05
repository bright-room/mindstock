import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { useHouseholds } from "../household/activeHousehold";
import { canManageMaster } from "../household/roles";
import { useUnarchiveProduct, type Product } from "./useProducts";

type Props = {
  // 同じ JAN のアーカイブ済み商品。null なら閉じている
  product: Product | null;
  householdId: string;
  onClose: () => void;
  onRestored: () => void;
};

// JAN が重なった相手がアーカイブ済みのとき、新しく作らずに在庫へ戻すよう誘導する。
export function ArchivedJanDialog({ product, householdId, onClose, onRestored }: Props) {
  const households = useHouseholds();
  const household = households.data?.find((h) => h.id === householdId);
  // 復元は owner だけ(サーバの権限と同じ)
  const restorable = household !== undefined && canManageMaster(household.myRole);
  const unarchive = useUnarchiveProduct(householdId);

  const restore = async () => {
    if (product === null) {
      return;
    }
    try {
      await unarchive.mutateAsync(product.id);
    } catch {
      showNotice("エラーが発生しました");
      return;
    }
    showNotice("在庫に戻しました");
    onRestored();
  };

  return (
    <Dialog
      open={product !== null}
      onClose={onClose}
      title="アーカイブした商品があります"
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            閉じる
          </Button>
          {restorable && (
            <Button disabled={unarchive.isPending} onClick={() => void restore()}>
              在庫に戻す
            </Button>
          )}
        </>
      }
    >
      <p className="m-0">
        {`同じJANコードの「${product?.name ?? ""}」がアーカイブされています。`}
        {restorable ? "記録と設定はそのままに在庫へ戻せます。" : "在庫に戻せるのはオーナーです。"}
      </p>
    </Dialog>
  );
}
