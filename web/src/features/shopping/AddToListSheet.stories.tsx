import type { Meta, StoryObj } from "@storybook/react-vite";
import { households, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { AddToListSheet } from "./AddToListSheet";

const meta: Meta<typeof AddToListSheet> = {
  title: "features/AddToListSheet",
  component: AddToListSheet,
  args: {
    open: true,
    householdId: households[0].id,
    stocks,
    onClose: () => {},
  },
  decorators: [withApi({})],
};
export default meta;

type S = StoryObj<typeof AddToListSheet>;

export const Default: S = {};
export const NoCandidates: S = { args: { stocks: stocks.filter((s) => s.need !== "none") } };
