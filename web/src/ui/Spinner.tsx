import { Loader2 } from "lucide-react";
import { cx } from "./cx";

type Props = { label?: string; className?: string };

export function Spinner({ label = "読み込み中", className }: Props) {
  return (
    <span role="progressbar" aria-label={label} className={cx("inline-flex", className)}>
      <Loader2 aria-hidden="true" className="size-5 animate-spin" />
    </span>
  );
}
