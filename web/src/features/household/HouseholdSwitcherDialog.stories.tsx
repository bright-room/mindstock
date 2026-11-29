import type { Meta, StoryObj } from "@storybook/react-vite";
import { households, session } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { HouseholdSwitcherDialog } from "./HouseholdSwitcherDialog";

const meta: Meta<typeof HouseholdSwitcherDialog> = {
  title: "features/HouseholdSwitcherDialog",
  component: HouseholdSwitcherDialog,
  args: { open: true, onClose: () => {} },
  decorators: [
    withApi({
      GET: {
        "/api/households": () => ({ data: { households } }),
        "/api/session": () => ({ data: session }),
      },
    }),
  ],
};
export default meta;

export const Default: StoryObj<typeof HouseholdSwitcherDialog> = {};
