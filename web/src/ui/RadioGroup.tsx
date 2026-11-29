import * as Radix from "@radix-ui/react-radio-group";
import { useId } from "react";

type Props<T extends string> = {
  label: string;
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
  options: Array<{ value: T; label: string; description?: string }>;
};

export function RadioGroup<T extends string>({ label, value, onChange, disabled, options }: Props<T>) {
  const prefix = useId();
  return (
    <Radix.Root
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={(v) => onChange(v as T)}
      className="flex flex-col gap-2"
    >
      {options.map((option) => {
        const id = `${prefix}-${option.value}`;
        return (
          <div
            key={option.value}
            className="flex items-start gap-3 rounded-sm border border-line bg-surface p-3"
          >
            <Radix.Item
              id={id}
              value={option.value}
              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2 border-ink-sub data-[state=checked]:border-primary-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
            >
              <Radix.Indicator className="size-2.5 rounded-full bg-primary-ink" />
            </Radix.Item>
            <label htmlFor={id} className="flex flex-col">
              <span className="text-base font-bold text-ink">{option.label}</span>
              {option.description && (
                <span className="text-sm text-ink-sub">{option.description}</span>
              )}
            </label>
          </div>
        );
      })}
    </Radix.Root>
  );
}
