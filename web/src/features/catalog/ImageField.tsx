import { useRef, type ChangeEvent } from "react";
import { ApiError } from "../../api/client";
import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { useRemoveProductImage, useUploadProductImage, type Product } from "./useProducts";

type Props = { product: Product; householdId: string };

// 一覧キャッシュの最新の商品を受け取り、画像の追加・変更・削除を即時に送る。
export function ImageField({ product, householdId }: Props) {
  const upload = useUploadProductImage(householdId);
  const remove = useRemoveProductImage(householdId);
  const input = useRef<HTMLInputElement>(null);
  const busy = upload.isPending || remove.isPending;

  const onPick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) {
      return;
    }
    try {
      await upload.mutateAsync({ productId: product.id, file });
    } catch (error) {
      showNotice(
        error instanceof ApiError && error.status === 400
          ? "画像を読み込めませんでした"
          : "エラーが発生しました",
      );
    }
  };

  const onRemove = async () => {
    try {
      await remove.mutateAsync(product.id);
    } catch {
      showNotice("エラーが発生しました");
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="m-0 text-sm font-bold">画像</p>
      <div className="flex items-center gap-3">
        {product.imageUrl !== undefined ? (
          <img
            src={product.imageUrl}
            alt={`${product.name}の画像`}
            className="size-20 rounded-card object-cover"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex size-20 items-center justify-center rounded-card bg-tint text-2xl font-bold text-primary-ink"
          >
            {product.name.slice(0, 1)}
          </div>
        )}
        <div className="flex flex-col items-start gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {product.imageUrl !== undefined ? "画像を変更" : "画像を追加"}
          </Button>
          {product.imageUrl !== undefined && (
            <Button variant="danger" size="sm" disabled={busy} onClick={() => void onRemove()}>
              削除
            </Button>
          )}
        </div>
      </div>
      <p className="m-0 text-[13px] text-ink-sub">
        正方形がおすすめ。未設定ならアイコンを表示します。
      </p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => void onPick(event)}
      />
    </div>
  );
}
