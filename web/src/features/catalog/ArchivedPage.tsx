import { showNotice } from "../../app/notice";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { ErrorState } from "../../ui/ErrorState";
import { ListGroup, ListRow } from "../../ui/ListGroup";
import { PageHeader } from "../../ui/PageHeader";
import { Spinner } from "../../ui/Spinner";
import { Thumbnail } from "../../ui/Thumbnail";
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
    <main>
      <PageHeader title="アーカイブした商品" onBack={onBack}>
        {products.isSuccess && household !== undefined && (
          <p className="m-0 text-sm text-band-sub">{`${household.name} · ${items.length}件`}</p>
        )}
      </PageHeader>
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-5 pb-8 pt-4">
        <p className="m-0 text-sm text-ink-sub">
          {restorable
            ? "いったん使うのをやめた商品。記録と設定はそのまま残っています。また必要になったら「在庫に戻す」。"
            : "いったん使うのをやめた商品。記録と設定はそのまま残っています。在庫に戻せるのはオーナーです。"}
        </p>
        {products.isPending ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : products.isError ? (
          <ErrorState
            message="読み込めませんでした"
            onRetry={() => void products.refetch()}
            retrying={products.isRefetching}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="アーカイブした商品はありません"
            description="商品の設定からアーカイブすると、ここに集まります。"
          />
        ) : (
          <ListGroup>
            {items.map((product) => (
              <div key={product.id} className="flex items-center rounded-row bg-surface pr-3">
                <div className="min-w-0 flex-1">
                  <ListRow
                    leading={
                      <span className="opacity-60">
                        <Thumbnail name={product.name} imageUrl={product.imageUrl} />
                      </span>
                    }
                    title={product.name}
                    subtitle={`単位: ${product.unit} · 最低 ${product.minimumStock}${product.unit}`}
                  />
                </div>
                {restorable && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={unarchive.isPending}
                    onClick={() => void restore(product.id)}
                  >
                    在庫に戻す
                  </Button>
                )}
              </div>
            ))}
          </ListGroup>
        )}
      </div>
    </main>
  );
}
