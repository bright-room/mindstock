import { ChevronDown, ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { IconButton } from "./IconButton";

type Props = {
  title: string;
  onBack?: () => void;
  household?: { name: string; onClick: () => void };
  actions?: ReactNode;
  children?: ReactNode;
};

export function PageHeader({ title, onBack, household, actions, children }: Props) {
  return (
    <section className="rounded-b-header bg-band px-5 pb-5 pt-6 text-white">
      <div className="mx-auto flex max-w-xl flex-col gap-4">
        {onBack !== undefined ? (
          <header className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <IconButton tone="onBand" label="戻る" onClick={onBack}>
                <ChevronLeft size={22} aria-hidden="true" />
              </IconButton>
              {actions !== undefined && <div className="flex shrink-0 gap-2 [&_:focus-visible]:outline-white">{actions}</div>}
            </div>
            <h1 className="m-0 line-clamp-2 text-[26px] font-extrabold">{title}</h1>
          </header>
        ) : (
        <header className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              {household !== undefined && (
                <button
                  type="button"
                  onClick={household.onClick}
                  className="flex items-center gap-1 self-start rounded-sm text-[13px] text-band-sub focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  {household.name}
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
              )}
              <h1 className="m-0 text-[30px] font-extrabold">{title}</h1>
            </div>
          </div>
          {actions !== undefined && <div className="flex shrink-0 gap-2 [&_:focus-visible]:outline-white">{actions}</div>}
        </header>
        )}
        {children}
      </div>
    </section>
  );
}
