import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bell, Plus } from "lucide-react";
import { IconButton } from "./IconButton";

const meta: Meta<typeof IconButton> = { title: "ui/IconButton", component: IconButton };
export default meta;

export const Tones: StoryObj<typeof IconButton> = {
  render: () => (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex gap-3 bg-ground p-4">
        <IconButton label="お知らせ" tone="surface">
          <Bell aria-hidden="true" className="size-5" />
        </IconButton>
      </div>
      <div className="flex gap-3 bg-band p-4">
        <IconButton label="お知らせ" tone="onBand">
          <Bell aria-hidden="true" className="size-5" />
        </IconButton>
        <IconButton label="商品を追加" tone="inverse">
          <Plus aria-hidden="true" className="size-5" />
        </IconButton>
      </div>
    </div>
  ),
};
