import { Search } from "lucide-react";

type Props = {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  // 指定がなければ placeholder をアクセシブルネームにする
  label?: string;
  autoFocus?: boolean;
  maxLength?: number;
};

export function SearchField({ value, onChange, placeholder, label, autoFocus, maxLength }: Props) {
  return (
    <div className="relative">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-ink-sub"
      />
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
        autoFocus={autoFocus}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        className="h-[46px] w-full rounded-full border border-line bg-surface pl-11 pr-4 text-base text-ink placeholder:text-ink-sub focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink"
      />
    </div>
  );
}
