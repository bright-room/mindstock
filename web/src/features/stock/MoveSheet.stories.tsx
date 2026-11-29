import type { Meta, StoryObj } from "@storybook/react-vite";
import { households, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { MoveSheet } from "./MoveSheet";

const meta: Meta<typeof MoveSheet> = {
  title: "features/MoveSheet",
  component: MoveSheet,
  args: {
    open: true,
    mode: "replenish",
    stock: stocks[1],
    householdId: households[0].id,
    onClose: () => {},
  },
  decorators: [withApi({})],
};
export default meta;

type S = StoryObj<typeof MoveSheet>;

export const Replenish: S = {};
export const Consume: S = { args: { mode: "consume" } };
// 在庫 0 の商品を消費すると 1 でも超過になり、確定ボタンが disabled になる
export const ConsumeOverStock: S = { args: { mode: "consume", stock: stocks[0] } };
export const HideDate: S = { args: { hideDate: true } };
