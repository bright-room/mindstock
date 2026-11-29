import { EmptyState } from "../../ui/EmptyState";
import { ErrorState } from "../../ui/ErrorState";
import { ListGroup, ListRow } from "../../ui/ListGroup";
import { PageHeader } from "../../ui/PageHeader";
import { Spinner } from "../../ui/Spinner";
import { groupByDay, timeOfDay } from "./grouping";
import { useActivity, type ActivityEntry } from "./useActivity";

type Props = {
  householdId: string;
  onOpenProduct: (productId: string) => void;
  now?: Date;
};

function summary(entry: ActivityEntry): string {
  const verb = entry.kind === "consumption" ? "消費" : "補充";
  const base = `${verb} ${entry.effectiveQuantity}${entry.product.unit} · ${entry.actor.displayName}`;
  return entry.correction !== undefined ? `${base} · 訂正済` : base;
}

export function ActivityPage({ householdId, onOpenProduct, now }: Props) {
  const activity = useActivity(householdId);
  const groups = groupByDay(activity.data ?? [], now ?? new Date());

  return (
    <main>
      <PageHeader title="履歴">
        <p className="m-0 text-[13px] text-band-sub">世帯のすべての記録</p>
      </PageHeader>
      <div className="mx-auto flex max-w-xl flex-col gap-4 px-5 pb-6 pt-4">
        {activity.isPending ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : activity.isError ? (
          <ErrorState
            message="履歴を読み込めませんでした"
            onRetry={() => void activity.refetch()}
            retrying={activity.isRefetching}
          />
        ) : groups.length === 0 ? (
          <EmptyState
            title="まだ記録がありません"
            description="補充や消費をすると、ここに事実が積み重なります。"
          />
        ) : (
          groups.map((group) => (
            <ListGroup key={group.label} title={group.label}>
              {group.entries.map((entry) => (
                <ListRow
                  key={entry.id}
                  title={entry.product.name}
                  subtitle={summary(entry)}
                  trailing={
                    <span className="shrink-0 text-[13px] text-ink-sub">
                      {timeOfDay(new Date(entry.occurredAt))}
                    </span>
                  }
                  onClick={() => onOpenProduct(entry.product.id)}
                />
              ))}
            </ListGroup>
          ))
        )}
      </div>
    </main>
  );
}
