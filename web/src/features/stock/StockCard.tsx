import ButtonBase from "@mui/material/ButtonBase";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import { forecastLabel, statusLabel, type Stock } from "./stockLabels";

type Props = { stock: Stock; grid: boolean; onOpen: () => void };

export function StockCard({ stock, grid, onOpen }: Props) {
  const { product } = stock;
  const thumbnail =
    product.imageUrl !== undefined ? (
      <img
        src={product.imageUrl}
        alt={`${product.name}の画像`}
        className="size-12 shrink-0 rounded object-cover"
      />
    ) : (
      <div
        aria-hidden
        className="flex size-12 shrink-0 items-center justify-center rounded bg-gray-100"
      >
        {product.name.slice(0, 1)}
      </div>
    );
  return (
    <ButtonBase
      onClick={onOpen}
      className={`rounded border border-gray-200 p-3 text-left ${
        grid ? "flex-col items-start gap-2" : "w-full justify-start gap-3"
      }`}
      sx={{ display: "flex", justifyContent: "flex-start" }}
    >
      {thumbnail}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Typography noWrap>{product.name}</Typography>
        <Typography variant="body2">{`${stock.quantity}${product.unit}`}</Typography>
        <div className="flex items-center gap-1">
          <Chip size="small" label={statusLabel(stock.status)} />
          {stock.forecastDays !== undefined && (
            <Typography variant="caption">{`· ${forecastLabel(stock.forecastDays)}`}</Typography>
          )}
        </div>
      </div>
    </ButtonBase>
  );
}
