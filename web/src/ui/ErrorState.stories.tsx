import type { Meta, StoryObj } from "@storybook/react-vite";
import { ErrorState } from "./ErrorState";

const meta: Meta<typeof ErrorState> = { title: "ui/ErrorState", component: ErrorState };
export default meta;

export const Default: StoryObj<typeof ErrorState> = {
  render: () => (
    <div className="bg-ground">
      <ErrorState message="読み込めませんでした。" onRetry={() => {}} />
    </div>
  ),
};

export const Retrying: StoryObj<typeof ErrorState> = {
  render: () => (
    <div className="bg-ground">
      <ErrorState message="読み込めませんでした。" onRetry={() => {}} retrying />
    </div>
  ),
};
