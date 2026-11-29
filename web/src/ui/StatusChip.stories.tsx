import type { Meta, StoryObj } from "@storybook/react-vite";
import { StatusChip } from "./StatusChip";

const meta: Meta<typeof StatusChip> = { title: "ui/StatusChip", component: StatusChip };
export default meta;

export const AllStatuses: StoryObj<typeof StatusChip> = {
  render: () => (
    <div className="flex gap-3 bg-surface p-4">
      <StatusChip status="out" />
      <StatusChip status="low" />
      <StatusChip status="ok" />
    </div>
  ),
};
