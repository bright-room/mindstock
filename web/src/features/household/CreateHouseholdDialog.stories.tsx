import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { failingRoute } from "../../testing/fakeApi";
import { withApi } from "../../testing/StoryProviders";
import { CreateHouseholdDialog } from "./CreateHouseholdDialog";

const meta: Meta<typeof CreateHouseholdDialog> = {
  title: "features/CreateHouseholdDialog",
  component: CreateHouseholdDialog,
  args: { open: true, onClose: () => {}, onCreated: () => {} },
};
export default meta;

type S = StoryObj<typeof CreateHouseholdDialog>;

export const Default: S = { decorators: [withApi({})] };
export const CreateFailed: S = {
  decorators: [withApi({ POST: { "/api/households": failingRoute } })],
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog"));
    await userEvent.click(dialog.getByRole("button", { name: "実家" }));
    await userEvent.click(dialog.getByRole("button", { name: "この世帯をつくる" }));
  },
};
