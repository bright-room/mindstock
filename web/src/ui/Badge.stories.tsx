import type { Meta, StoryObj } from "@storybook/react-vite";
import { Badge } from "./Badge";

const meta: Meta<typeof Badge> = { title: "ui/Badge", component: Badge };
export default meta;

export const Default: StoryObj<typeof Badge> = {
  render: () => (
    <div className="flex gap-3 bg-surface p-4">
      <Badge>あなた</Badge>
      <Badge>自分で追加</Badge>
      <Badge>訂正済</Badge>
    </div>
  ),
};
