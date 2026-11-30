type Props = { value: number; min: number; max?: number; onChange: (value: number) => void };

const round =
  "inline-flex size-11 items-center justify-center rounded-full border border-line bg-surface text-xl font-bold text-ink disabled:opacity-[0.45] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink";

// 数量を 1 ずつ増減する。補充・消費シートと訂正ダイアログで共有する。
export function QuantityStepper({ value, min, max, onChange }: Props) {
  return (
    <div className="flex items-center justify-center gap-4">
      <button
        type="button"
        aria-label="減らす"
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        className={round}
      >
        −
      </button>
      <p
        aria-live="polite"
        className="min-w-10 text-center text-[40px] font-extrabold leading-none text-ink"
      >
        {value}
      </p>
      <button
        type="button"
        aria-label="増やす"
        disabled={max !== undefined && value >= max}
        onClick={() => onChange(value + 1)}
        className={round}
      >
        +
      </button>
    </div>
  );
}
