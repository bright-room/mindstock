import type { Meta, StoryObj } from "@storybook/react-vite";
import { households, productWithImage, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { ProductSettingsDialog } from "./ProductSettingsDialog";

const meta: Meta<typeof ProductSettingsDialog> = {
  title: "features/ProductSettingsDialog",
  component: ProductSettingsDialog,
  args: {
    open: true,
    product: stocks[1].product,
    quantity: stocks[1].quantity,
    householdId: households[0].id,
    onClose: () => {},
  },
  decorators: [withApi({})],
};
export default meta;

type S = StoryObj<typeof ProductSettingsDialog>;

// 在庫が残っていてアーカイブできない
export const Default: S = {};
export const WithImage: S = { args: { product: productWithImage, quantity: 3 } };
// 在庫 0 でアーカイブできる
export const Archivable: S = { args: { product: stocks[0].product, quantity: 0 } };
// 単位が選択肢にない商品は自由入力になる
export const CustomUnit: S = { args: { product: { ...stocks[1].product, unit: "パック" } } };
