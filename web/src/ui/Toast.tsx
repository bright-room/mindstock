import * as RadixToast from "@radix-ui/react-toast";

export type ToastProps = {
  message: string | null;
  onClose: () => void;
};

export function Toast({ message, onClose }: ToastProps) {
  return (
    <RadixToast.Provider duration={6000} swipeDirection="down">
      <RadixToast.Root
        open={message !== null}
        onOpenChange={(next) => !next && onClose()}
        className="rounded-full bg-nav px-5 py-3 text-sm text-white shadow-lg"
      >
        <RadixToast.Description>{message}</RadixToast.Description>
      </RadixToast.Root>
      <RadixToast.Viewport className="fixed inset-x-0 bottom-[calc(96px+env(safe-area-inset-bottom))] z-60 m-0 flex list-none flex-col items-center p-0 px-4 outline-none min-[840px]:bottom-6" />
    </RadixToast.Provider>
  );
}
