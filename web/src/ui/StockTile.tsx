import { forecastLabel, type Stock } from "../features/stock/stockLabels";
import { StatusChip } from "./StatusChip";
import { Thumbnail } from "./Thumbnail";

type Props = { stock: Stock; onOpen: () => void };

export function StockTile({ stock, onOpen }: Props) {
  const { product } = stock;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-w-0 flex-col gap-2 rounded-card bg-surface p-3.5 text-left shadow-[0_1px_0_var(--color-line)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
    >
      <span className="flex items-center justify-between">
        <Thumbnail name={product.name} imageUrl={product.imageUrl} size={36} />
        <StatusChip status={stock.status} />
      </span>
      <span className="truncate text-sm font-bold">{product.name}</span>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-xl font-extrabold">{`${stock.quantity}${product.unit}`}</span>
        {stock.forecastDays !== undefined && (
          <span className="text-[11px] text-ink-sub">{forecastLabel(stock.forecastDays)}</span>
        )}
      </span>
    </button>
  );
}
