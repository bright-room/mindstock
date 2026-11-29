import type { ReactNode } from "react";
import { cx } from "./cx";

export function ListGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      {title !== undefined && (
        <h2 className="m-0 px-1 text-[13px] font-bold text-ink-sub">{title}</h2>
      )}
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

type RowProps = {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  // 選択中の行(onClick があるときだけ効く)
  current?: boolean;
};

export function ListRow({ title, subtitle, leading, trailing, onClick, current }: RowProps) {
  const body = (
    <>
      {leading}
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <span className="text-base font-bold text-ink">{title}</span>
        {subtitle !== undefined && <span className="text-[13px] text-ink-sub">{subtitle}</span>}
      </span>
      {trailing}
    </>
  );
  const base = "flex min-h-14 w-full items-center gap-3 rounded-row bg-surface px-4 py-3";
  if (onClick !== undefined) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-current={current ? "true" : undefined}
        className={cx(
          base,
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-ink",
        )}
      >
        {body}
      </button>
    );
  }
  return <div className={base}>{body}</div>;
}
