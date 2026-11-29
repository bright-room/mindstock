import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { RenameDialog } from "./RenameDialog";

const meta: Meta<typeof RenameDialog> = {
  title: "features/RenameDialog",
  component: RenameDialog,
  args: {
    open: true,
    title: "世帯名を変更",
    label: "世帯名",
    initial: "わが家",
    maxLength: 30,
    onClose: () => {},
    onSubmit: () => Promise.resolve(),
  },
};
export default meta;

type S = StoryObj<typeof RenameDialog>;

export const Default: S = {};
export const SaveFailed: S = {
  args: { onSubmit: () => Promise.reject(new Error("network")) },
  play: async () => {
    const dialog = within(await within(document.body).findByRole("dialog"));
    await userEvent.click(dialog.getByRole("button", { name: "保存" }));
  },
};
