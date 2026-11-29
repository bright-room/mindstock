import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";

const meta: Meta<typeof EmptyState> = { title: "ui/EmptyState", component: EmptyState };
export default meta;

export const Default: StoryObj<typeof EmptyState> = {
  render: () => (
    <div className="bg-ground">
      <EmptyState
        title="まだ商品がありません"
        description="商品を追加すると、ここに在庫が並びます。"
        action={<Button>商品を追加</Button>}
      />
    </div>
  ),
};

export const TitleOnly: StoryObj<typeof EmptyState> = {
  render: () => (
    <div className="bg-ground">
      <EmptyState title="履歴はありません" />
    </div>
  ),
};
