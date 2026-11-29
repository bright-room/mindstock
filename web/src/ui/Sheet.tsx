import * as RadixDialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { useRestoreFocus } from "./useRestoreFocus";

export type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
};

// 狭い画面では下端のシート、840px 以上では中央の Dialog と同じ見た目になる。
export function Sheet({ open, onClose, title, description, children }: SheetProps) {
  const restoreFocus = useRestoreFocus();
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <RadixDialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          {...restoreFocus}
          tabIndex={-1}
          className="outline-none fixed inset-x-0 bottom-0 z-50 flex max-h-[85vh] flex-col overflow-y-auto rounded-t-band bg-surface px-6 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-ink shadow-lg min-[840px]:inset-x-auto min-[840px]:top-1/2 min-[840px]:bottom-auto min-[840px]:left-1/2 min-[840px]:w-[calc(100%-2rem)] min-[840px]:max-w-sm min-[840px]:-translate-x-1/2 min-[840px]:-translate-y-1/2 min-[840px]:rounded-card min-[840px]:p-6"
        >
          <div aria-hidden="true" className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-line min-[840px]:hidden" />
          <RadixDialog.Title className="text-lg font-bold">{title}</RadixDialog.Title>
          {description ? (
            <RadixDialog.Description className="mt-1 text-sm text-ink-sub">{description}</RadixDialog.Description>
          ) : null}
          <div className="mt-4">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
