import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { TextField } from "../../ui/TextField";
import { ArchivedJanDialog } from "./ArchivedJanDialog";
import { ImageField } from "./ImageField";
import { parseJan } from "./jan";
import { isValidName, isValidUnit, parseMinimumStock } from "./productInput";
import { UnitField } from "./UnitField";
import { useJanConflict } from "./useJanConflict";
import { useArchiveProduct, useChangeProductSettings, type Product } from "./useProducts";

const GENERIC_ERROR = "エラーが発生しました";

type Props = {
  open: boolean;
  product: Product;
  quantity: number;
  householdId: string;
  onClose: () => void;
  onArchived?: () => void;
};

export function ProductSettingsDialog({
  open,
  product,
  quantity,
  householdId,
  onClose,
  onArchived,
}: Props) {
  const queryClient = useQueryClient();
  const change = useChangeProductSettings(householdId);
  const archive = useArchiveProduct(householdId);
  const conflict = useJanConflict(householdId);
  const [name, setName] = useState(product.name);
  // 空なら JAN なし
  const [janText, setJanText] = useState(product.jan ?? "");
  const [unit, setUnit] = useState(product.unit);
  const [minimumStock, setMinimumStock] = useState(String(product.minimumStock));

  const stock = parseMinimumStock(minimumStock);
  const janBlank = janText.trim() === "";
  const jan = janBlank ? null : parseJan(janText);
  const janValid = janBlank || jan !== null;
  // 入力途中は黙り、13 文字以上で不正なときだけエラーを出す
  const janMalformed = !janValid && janText.trim().length >= 13;
  const valid = isValidName(name) && janValid && isValidUnit(unit) && stock !== null;
  const changed =
    name.trim() !== product.name ||
    jan !== (product.jan ?? null) ||
    unit.trim() !== product.unit ||
    stock !== product.minimumStock;

  const save = async () => {
    if (!valid || stock === null) {
      return;
    }
    try {
      await change.mutateAsync({
        productId: product.id,
        name: name.trim(),
        jan,
        unit: unit.trim(),
        minimumStock: stock,
      });
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        // 他の端末で消えた・世帯から外された商品。一覧を取り直して閉じる
        showNotice("この商品は見つかりませんでした");
        void queryClient.invalidateQueries({ queryKey: ["stocks", householdId] });
        onClose();
        return;
      }
      if (error instanceof ApiError && error.status === 409 && jan !== null) {
        // 世帯にこの JAN の商品がある。アーカイブ済みなら復元へ誘導し、そうでなければ入力を保ったまま直してもらう
        await conflict.handle(jan);
        return;
      }
      showNotice(GENERIC_ERROR);
    }
  };

  const archiveProduct = async () => {
    try {
      await archive.mutateAsync(product.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        // 他の端末で在庫が増えていた。在庫を取り直して数量の表示を直す
        showNotice("在庫が残っているためアーカイブできません");
        void queryClient.invalidateQueries({ queryKey: ["stocks", householdId] });
        return;
      }
      showNotice(GENERIC_ERROR);
      return;
    }
    showNotice("アーカイブしました");
    onClose();
    onArchived?.();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="商品マスタの編集"
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            閉じる
          </Button>
          <Button disabled={!valid || !changed || change.isPending} onClick={() => void save()}>
            変更を保存
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <TextField label="商品名" value={name} onChange={(event) => setName(event.target.value)} />
        <TextField
          label="JANコード"
          value={janText}
          onChange={(event) => setJanText(event.target.value)}
          inputMode="numeric"
          error={janMalformed ? "JANコードが正しくありません" : undefined}
          hint="13桁または8桁。空にするとJANコードなしになります"
        />
        <UnitField value={unit} onChange={setUnit} />
        {/* 画像は product prop(一覧キャッシュの最新)から描く。unit/最低在庫のフォーム状態とは独立 */}
        <ImageField product={product} householdId={householdId} />
        <TextField
          label="最低在庫"
          type="number"
          value={minimumStock}
          onChange={(event) => setMinimumStock(event.target.value)}
          hint="これ以下で買い物リストへ"
          min={0}
          inputMode="numeric"
        />
        <div className="flex flex-col gap-2">
          <Button
            variant="danger"
            disabled={quantity !== 0 || archive.isPending}
            onClick={() => void archiveProduct()}
          >
            この商品をアーカイブ
          </Button>
          <p className="m-0 text-[13px] text-ink-sub">
            {quantity !== 0
              ? `在庫が ${quantity}${product.unit} 残っています。アーカイブは在庫が 0${product.unit} のときだけできます。先に使い切ってください。`
              : "在庫一覧・買い物リストから外れますが、記録も設定も残ります。「アーカイブした商品」からいつでも在庫に戻せます。"}
          </p>
        </div>
      </div>
      {/* 親のダイアログの中に置いて、重ねて開く。戻した後も編集中の商品の入力は残す */}
      <ArchivedJanDialog
        product={conflict.archived}
        householdId={householdId}
        onClose={conflict.close}
        onRestored={conflict.close}
      />
    </Dialog>
  );
}
