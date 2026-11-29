import type { ReactNode } from "react";

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <p className="m-0 text-base font-bold text-ink">{title}</p>
      {description !== undefined && <p className="m-0 text-sm text-ink-sub">{description}</p>}
      {action}
    </div>
  );
}
