import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { ScanDialog } from "./ScanDialog";

// Story ではカメラを使わず、getUserMedia を差し替える
function withCamera(getUserMedia: () => Promise<MediaStream>): Decorator {
  return (Story) => {
    Object.defineProperty(navigator, "mediaDevices", {
      value: { getUserMedia },
      configurable: true,
    });
    return <Story />;
  };
}

const meta: Meta<typeof ScanDialog> = {
  title: "features/ScanDialog",
  component: ScanDialog,
  args: { open: true, onClose: () => {}, onDetected: () => {} },
};
export default meta;

type S = StoryObj<typeof ScanDialog>;

// カメラ起動中の見た目(映像は来ない)
export const Default: S = {
  decorators: [withCamera(() => new Promise(() => {}))],
};

export const PermissionDenied: S = {
  decorators: [
    withCamera(() => Promise.reject(new DOMException("", "NotAllowedError"))),
  ],
};
