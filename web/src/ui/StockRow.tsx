import { forecastLabel, type Stock } from "../features/stock/stockLabels";
import { StatusChip } from "./StatusChip";
import { Thumbnail } from "./Thumbnail";

type Props = { stock: Stock; onOpen: () => void };

export function StockRow({ stock, onOpen }: Props) {
  const { product } = stock;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-row bg-surface px-3.5 py-2.5 text-left shadow-[0_1px_0_var(--color-line)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
    >
      <Thumbnail name={product.name} imageUrl={product.imageUrl} size={40} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-bold">{product.name}</span>
        {stock.forecastDays !== undefined && (
          <span className="text-xs text-ink-sub">{forecastLabel(stock.forecastDays)}</span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="whitespace-nowrap text-[17px] font-extrabold">{`${stock.quantity}${product.unit}`}</span>
        <StatusChip status={stock.status} />
      </span>
    </button>
  );
}
