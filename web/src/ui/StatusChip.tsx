import { statusLabel, type StockStatus } from "../features/stock/stockLabels";
import { cx } from "./cx";

const tones: Record<StockStatus, string> = {
  out: "bg-status-out text-status-out-ink",
  low: "bg-status-low text-status-low-ink",
  ok: "bg-status-ok text-status-ok-ink",
};

export function StatusChip({ status }: { status: StockStatus }) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-extrabold",
        tones[status],
      )}
    >
      {statusLabel(status)}
    </span>
  );
}
