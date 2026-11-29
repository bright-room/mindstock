import type { Meta, StoryObj } from "@storybook/react-vite";
import { Thumbnail } from "./Thumbnail";

const meta: Meta<typeof Thumbnail> = { title: "ui/Thumbnail", component: Thumbnail };
export default meta;

const image =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#E8833A"/></svg>',
  );

export const Variants: StoryObj<typeof Thumbnail> = {
  render: () => (
    <div className="flex items-center gap-3 p-4">
      <Thumbnail name="牛乳" imageUrl={image} size={36} />
      <Thumbnail name="牛乳" imageUrl={image} size={40} />
      <Thumbnail name="牛乳" imageUrl={image} size={48} />
      <Thumbnail name="牛乳" size={36} />
      <Thumbnail name="牛乳" size={40} />
      <Thumbnail name="牛乳" size={48} />
    </div>
  ),
};
