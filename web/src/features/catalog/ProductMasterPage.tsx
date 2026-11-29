import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { ErrorState } from "../../ui/ErrorState";
import { ListGroup, ListRow } from "../../ui/ListGroup";
import { PageHeader } from "../../ui/PageHeader";
import { Spinner } from "../../ui/Spinner";
import { Thumbnail } from "../../ui/Thumbnail";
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
    <main>
      <PageHeader
        title="商品マスタ"
        onBack={onBack}
        actions={
          <Button size="sm" icon={<Plus size={16} aria-hidden="true" />} onClick={onAddProduct}>
            商品を追加
          </Button>
        }
      >
        <p className="m-0 text-sm text-band-sub">
          {stocks.isSuccess ? `${active.name} · ${items.length}品目` : active.name}
        </p>
      </PageHeader>
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-5 pb-8 pt-4">
        <p className="m-0 text-sm text-ink-sub">
          各商品の単位と最低在庫を設定できます。タップして編集。
        </p>
        {stocks.isPending ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : stocks.isError ? (
          <ErrorState
            message="読み込めませんでした"
            onRetry={() => void stocks.refetch()}
            retrying={stocks.isRefetching}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="まだ商品がありません"
            description="「商品を追加」から大元のマスタを選んで採用しましょう。"
          />
        ) : (
          <ListGroup>
            {items.map(({ product, quantity }) => (
              <ListRow
                key={product.id}
                leading={<Thumbnail name={product.name} imageUrl={product.imageUrl} />}
                title={product.name}
                subtitle={`単位: ${product.unit} · 在庫 ${quantity}${product.unit}`}
                onClick={() => setSelectedId(product.id)}
              />
            ))}
          </ListGroup>
        )}
      </div>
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
