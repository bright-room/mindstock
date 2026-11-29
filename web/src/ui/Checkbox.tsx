import * as Radix from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";
import { useId } from "react";
import { cx } from "./cx";

type Props = {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  label: string;
  className?: string;
};

export function Checkbox({ checked, onCheckedChange, label, className }: Props) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cx("flex min-h-11 cursor-pointer items-center gap-3 text-base text-ink", className)}
    >
      <Radix.Root
        id={id}
        checked={checked}
        onCheckedChange={(v) => onCheckedChange(v === true)}
        className="flex size-6 shrink-0 items-center justify-center rounded-[8px] border-2 border-line bg-surface data-[state=checked]:border-primary data-[state=checked]:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
      >
        <Radix.Indicator>
          <Check aria-hidden="true" className="size-4 text-ink" />
        </Radix.Indicator>
      </Radix.Root>
      {label}
    </label>
  );
}
