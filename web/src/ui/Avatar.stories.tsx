import type { Meta, StoryObj } from "@storybook/react-vite";
import { Avatar } from "./Avatar";

const meta: Meta<typeof Avatar> = { title: "ui/Avatar", component: Avatar };
export default meta;

export const Sizes: StoryObj<typeof Avatar> = {
  render: () => (
    <div className="flex items-center gap-3 p-4">
      <Avatar name="花子" size={32} />
      <Avatar name="太郎" size={40} />
    </div>
  ),
};
