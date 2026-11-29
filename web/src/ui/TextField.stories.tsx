import type { Meta, StoryObj } from "@storybook/react-vite";
import { TextField } from "./TextField";

const meta: Meta<typeof TextField> = { title: "ui/TextField", component: TextField };
export default meta;

export const States: StoryObj<typeof TextField> = {
  render: () => (
    <div className="flex max-w-sm flex-col gap-4 bg-ground p-4">
      <TextField label="世帯名" placeholder="例: 野中家" />
      <TextField label="世帯名" error="入力してください" defaultValue="" />
      <TextField label="メモ" hint="任意" multiline />
    </div>
  ),
};
