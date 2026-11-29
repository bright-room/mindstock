import type { Meta, StoryObj } from "@storybook/react-vite";
import { households, movements, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { CorrectDialog } from "./CorrectDialog";

const meta: Meta<typeof CorrectDialog> = {
  title: "features/CorrectDialog",
  component: CorrectDialog,
  args: {
    open: true,
    movement: movements[0],
    householdId: households[0].id,
    productId: stocks[1].product.id,
    onClose: () => {},
  },
  decorators: [withApi({})],
};
export default meta;

type S = StoryObj<typeof CorrectDialog>;

export const Default: S = {};
export const Corrected: S = { args: { movement: movements[1] } };
