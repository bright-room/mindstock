import { LayoutGrid, List } from "lucide-react";
import { cx } from "./cx";

type Props = { value: "list" | "grid"; onChange: (v: "list" | "grid") => void };

const items = [
  { value: "list", label: "リスト", Icon: List },
  { value: "grid", label: "グリッド", Icon: LayoutGrid },
] as const;

export function ViewToggle({ value, onChange }: Props) {
  return (
    <div className="inline-flex gap-1 rounded-full bg-tint-muted p-1">
      {items.map(({ value: v, label, Icon }) => (
        <button
          key={v}
          type="button"
          aria-label={label}
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cx(
            "inline-flex size-9 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink",
            value === v ? "bg-surface text-primary-ink" : "text-ink-sub",
          )}
        >
          <Icon aria-hidden="true" className="size-5" />
        </button>
      ))}
    </div>
  );
}
