import * as RadixDialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { useRestoreFocus } from "./useRestoreFocus";

export type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  actions?: ReactNode;
};

export function Dialog({ open, onClose, title, description, children, actions }: DialogProps) {
  const restoreFocus = useRestoreFocus();
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <RadixDialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          {...restoreFocus}
          tabIndex={-1}
          className="outline-none fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card bg-surface p-6 text-ink shadow-lg"
        >
          <RadixDialog.Title className="text-lg font-bold">{title}</RadixDialog.Title>
          {description ? (
            <RadixDialog.Description className="mt-1 text-sm text-ink-sub">{description}</RadixDialog.Description>
          ) : null}
          <div className="mt-4">{children}</div>
          {actions ? <div className="mt-6 flex justify-end gap-2">{actions}</div> : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
