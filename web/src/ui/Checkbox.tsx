import * as Radix from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import { useId } from "react";
import { cx } from "./cx";

type Props = {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: string;
  // true なら文言は見せず、アクセシブルネームだけに使う(隣に名前を出す行向け)
  hideLabel?: boolean;
  className?: string;
};

export function Checkbox({ checked, onCheckedChange, label, hideLabel = false, className }: Props) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cx("flex min-h-11 cursor-pointer items-center gap-3 text-base text-ink", className)}
    >
      <Radix.Root
        id={id}
        aria-label={hideLabel ? label : undefined}
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(v === true)}
        className="flex size-6 shrink-0 items-center justify-center rounded-[8px] border-2 border-line bg-surface data-[state=checked]:border-primary data-[state=checked]:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
      >
        <Radix.Indicator>
          <Check aria-hidden="true" className="size-4 text-ink" />
        </Radix.Indicator>
      </Radix.Root>
      {hideLabel ? null : label}
    </label>
  );
}
