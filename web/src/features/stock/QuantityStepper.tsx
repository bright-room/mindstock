import Button from "@mui/material/Button";
import Typography from "@mui/material/Typography";

type Props = { value: number; min: number; onChange: (value: number) => void };

// 数量を 1 ずつ増減する。補充・消費シートと訂正ダイアログで共有する。
export function QuantityStepper({ value, min, onChange }: Props) {
  return (
    <div className="flex items-center justify-center gap-4">
      <Button
        variant="outlined"
        aria-label="減らす"
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </Button>
      <Typography variant="h4" component="p" aria-live="polite">
        {value}
      </Typography>
      <Button variant="outlined" aria-label="増やす" onClick={() => onChange(value + 1)}>
        +
      </Button>
    </div>
  );
}
