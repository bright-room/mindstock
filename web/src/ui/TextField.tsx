import { type InputHTMLAttributes, useId } from "react";
import { cx } from "./cx";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  hint?: string;
  multiline?: boolean;
};

export function TextField({
  label,
  error,
  hint,
  multiline = false,
  className,
  id,
  ...rest
}: Props) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const noteId = `${inputId}-note`;
  const note = error ?? hint;
  const shared = {
    id: inputId,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": note ? noteId : undefined,
  };
  const base = cx(
    "w-full rounded-sm border bg-surface px-4 text-base text-ink placeholder:text-ink-sub focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink",
    error ? "border-status-out-ink" : "border-line",
    className,
  );
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-bold text-ink">
        {label}
      </label>
      {multiline ? (
        <textarea
          {...(rest as InputHTMLAttributes<HTMLTextAreaElement>)}
          {...shared}
          className={cx(base, "min-h-24 py-3")}
        />
      ) : (
        <input {...rest} {...shared} className={cx(base, "h-12")} />
      )}
      {note && (
        <p id={noteId} className={cx("text-sm", error ? "text-status-out-ink" : "text-ink-sub")}>
          {note}
        </p>
      )}
    </div>
  );
}
