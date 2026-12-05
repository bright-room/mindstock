import type { Meta, StoryObj } from "@storybook/react-vite";
import { stocks } from "../../testing/samples";
import { ScanResultSheet } from "./ScanResultSheet";

const meta: Meta<typeof ScanResultSheet> = {
  title: "features/ScanResultSheet",
  component: ScanResultSheet,
  args: {
    stock: stocks[1],
    canEdit: true,
    onClose: () => {},
    onMove: () => {},
    onOpenProduct: () => {},
  },
};
export default meta;

type S = StoryObj<typeof ScanResultSheet>;

export const Editable: S = {};
export const ViewOnly: S = { args: { canEdit: false } };
