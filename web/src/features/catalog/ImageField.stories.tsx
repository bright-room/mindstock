import type { Meta, StoryObj } from "@storybook/react-vite";
import { households, productWithImage, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { ImageField } from "./ImageField";

const meta: Meta<typeof ImageField> = {
  title: "features/ImageField",
  component: ImageField,
  args: { product: stocks[3].product, householdId: households[0].id },
  decorators: [
    withApi({}),
    (Story) => (
      <div className="max-w-sm bg-ground p-5">
        <Story />
      </div>
    ),
  ],
};
export default meta;

type S = StoryObj<typeof ImageField>;

export const NoImage: S = {};
export const WithImage: S = { args: { product: productWithImage } };
