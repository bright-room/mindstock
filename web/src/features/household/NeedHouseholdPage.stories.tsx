import type { Meta, StoryObj } from "@storybook/react-vite";
import { withApi } from "../../testing/StoryProviders";
import { NeedHouseholdPage } from "./NeedHouseholdPage";

const meta: Meta<typeof NeedHouseholdPage> = {
  title: "features/NeedHouseholdPage",
  component: NeedHouseholdPage,
  args: { onReady: () => {} },
  decorators: [withApi({})],
};
export default meta;

export const Default: StoryObj<typeof NeedHouseholdPage> = {};
