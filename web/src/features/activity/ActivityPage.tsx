import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Typography from "@mui/material/Typography";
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
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <header>
        <Typography variant="h5" component="h1">
          履歴
        </Typography>
        <Typography variant="body2">世帯のすべての記録</Typography>
      </header>
      {activity.isPending ? (
        <CircularProgress className="self-center" />
      ) : activity.isError ? (
        <div className="flex flex-col items-center gap-2 py-8">
          <Typography>履歴を読み込めませんでした</Typography>
          <Button variant="outlined" onClick={() => void activity.refetch()}>
            再試行
          </Button>
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-8 text-center">
          <Typography>まだ記録がありません</Typography>
          <Typography variant="body2">補充や消費をすると、ここに事実が積み重なります。</Typography>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.label} className="flex flex-col gap-2">
            <Typography variant="subtitle2" component="h2">
              {group.label}
            </Typography>
            <ul className="flex flex-col gap-2">
              {group.entries.map((entry) => (
                <li key={entry.id}>
                  <Button
                    fullWidth
                    color="inherit"
                    className="justify-between rounded bg-gray-100 p-2 text-left normal-case"
                    onClick={() => onOpenProduct(entry.product.id)}
                  >
                    <span className="flex min-w-0 flex-col items-start">
                      <Typography>{entry.product.name}</Typography>
                      <Typography variant="body2">{summary(entry)}</Typography>
                    </span>
                    <Typography variant="body2">
                      {timeOfDay(new Date(entry.occurredAt))}
                    </Typography>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </main>
  );
}
