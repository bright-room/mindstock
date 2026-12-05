import { Button } from "../../ui/Button";
import { Sheet } from "../../ui/Sheet";
import type { Stock } from "./stockLabels";

type Props = {
  stock: Stock | null;
  canEdit: boolean;
  onClose: () => void;
  onMove: (mode: "replenish" | "consume") => void;
  onOpenProduct: (productId: string) => void;
};

// バーコードで呼び出した在庫の現在数と、そこから進む操作を出す。
export function ScanResultSheet({ stock, canEdit, onClose, onMove, onOpenProduct }: Props) {
  return (
    <Sheet open={stock !== null} onClose={onClose} title={stock?.product.name ?? ""}>
      {stock !== null && (
        <div className="mt-3 flex flex-col gap-3">
          <p className="m-0 text-base">{`残り ${stock.quantity} ${stock.product.unit}`}</p>
          {canEdit && (
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => onMove("consume")}>
                使った
              </Button>
              <Button className="flex-1" onClick={() => onMove("replenish")}>
                補充した
              </Button>
            </div>
          )}
          <Button variant="ghost" onClick={() => onOpenProduct(stock.product.id)}>
            詳細を見る
          </Button>
        </div>
      )}
    </Sheet>
  );
}
