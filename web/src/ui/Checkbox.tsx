import * as Radix from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import { useId } from "react";
import { cx } from "./cx";

type Props = {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: string;
  // true なら文言は見せず、アクセシブルネームだけに使う(隣に名前を出す行向け)。className は効かない
  hideLabel?: boolean;
  className?: string;
};

const boxClass =
  "flex size-6 shrink-0 items-center justify-center rounded-[8px] border-2 border-ink-sub bg-surface";
const checkedClass = "group-data-[state=checked]:border-primary group-data-[state=checked]:bg-primary";

export function Checkbox({ checked, onCheckedChange, label, hideLabel = false, className }: Props) {
  const id = useId();
  const indicator = (
    <Radix.Indicator>
      <Check aria-hidden="true" className="size-4 text-ink" />
    </Radix.Indicator>
  );
  const focus =
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink";
  if (hideLabel) {
    // 24px の枠を 44×44 の押せる領域の中央に置く
    return (
      <Radix.Root
        aria-label={label}
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(v === true)}
        className={`group flex size-11 shrink-0 items-center justify-center rounded-full ${focus}`}
      >
        <span className={`${boxClass} ${checkedClass}`}>{indicator}</span>
      </Radix.Root>
    );
  }
  return (
    <label
      htmlFor={id}
      className={cx("flex min-h-11 cursor-pointer items-center gap-3 text-base text-ink", className)}
    >
      <Radix.Root
        id={id}
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(v === true)}
        className={`group flex shrink-0 rounded-[8px] ${focus}`}
      >
        <span className={`${boxClass} ${checkedClass}`}>{indicator}</span>
      </Radix.Root>
      {label}
    </label>
  );
}
