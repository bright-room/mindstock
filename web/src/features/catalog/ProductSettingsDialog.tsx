import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { ImageField } from "./ImageField";
import { isValidUnit, parseMinimumStock } from "./productInput";
import { UnitField } from "./UnitField";
import { useChangeProductSettings, type Product } from "./useProducts";

const GENERIC_ERROR = "エラーが発生しました";

type Props = {
  open: boolean;
  product: Product;
  householdId: string;
  onClose: () => void;
};

export function ProductSettingsDialog({ open, product, householdId, onClose }: Props) {
  const queryClient = useQueryClient();
  const change = useChangeProductSettings(householdId);
  const [unit, setUnit] = useState(product.unit);
  const [minimumStock, setMinimumStock] = useState(String(product.minimumStock));

  const stock = parseMinimumStock(minimumStock);
  const valid = isValidUnit(unit) && stock !== null;
  const changed = unit.trim() !== product.unit || stock !== product.minimumStock;

  const save = async () => {
    if (!valid || stock === null) {
      return;
    }
    try {
      await change.mutateAsync({ productId: product.id, unit: unit.trim(), minimumStock: stock });
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        // 他の端末で消えた・世帯から外された商品。一覧を取り直して閉じる
        showNotice("この商品は見つかりませんでした");
        void queryClient.invalidateQueries({ queryKey: ["products", householdId] });
        onClose();
        return;
      }
      showNotice(GENERIC_ERROR);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>商品マスタの編集</DialogTitle>
      <DialogContent className="flex flex-col gap-4">
        <TextField
          label="商品名"
          value={product.name}
          helperText="商品名は変更できません。"
          margin="dense"
          slotProps={{ input: { readOnly: true } }}
        />
        <UnitField value={unit} onChange={setUnit} />
        {/* 画像は product prop(一覧キャッシュの最新)から描く。unit/最低在庫のフォーム状態とは独立 */}
        <ImageField product={product} householdId={householdId} />
        <TextField
          label="最低在庫"
          type="number"
          value={minimumStock}
          onChange={(event) => setMinimumStock(event.target.value)}
          helperText="これ以下で買い物リストへ"
          slotProps={{ htmlInput: { min: 0, inputMode: "numeric" } }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>閉じる</Button>
        <Button
          variant="contained"
          disabled={!valid || !changed || change.isPending}
          onClick={() => void save()}
        >
          変更を保存
        </Button>
      </DialogActions>
    </Dialog>
  );
}
