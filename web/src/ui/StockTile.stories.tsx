import type { Meta, StoryObj } from "@storybook/react-vite";
import { stocks } from "../testing/samples";
import { StockTile } from "./StockTile";

const meta: Meta<typeof StockTile> = { title: "ui/StockTile", component: StockTile };
export default meta;

const [out, low, ok] = [stocks[0], stocks[1], stocks[3]];
const longName = "とても長い商品名のトイレットペーパー超吸収ダブル十二ロール入り";
const image =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='36' height='36'><rect width='36' height='36' fill='%23E8833A'/></svg>";

export const States: StoryObj<typeof StockTile> = {
  render: () => (
    <div className="grid grid-cols-2 gap-3 bg-ground p-5">
      <StockTile stock={out} onOpen={() => {}} />
      <StockTile stock={low} onOpen={() => {}} />
      <StockTile stock={ok} onOpen={() => {}} />
    </div>
  ),
};

export const LongName: StoryObj<typeof StockTile> = {
  render: () => (
    <div className="grid grid-cols-2 gap-3 bg-ground p-5">
      <StockTile
        stock={{ ...low, product: { ...low.product, name: longName } }}
        onOpen={() => {}}
      />
    </div>
  ),
};

export const WithImage: StoryObj<typeof StockTile> = {
  render: () => (
    <div className="grid grid-cols-2 gap-3 bg-ground p-5">
      <StockTile
        stock={{ ...ok, product: { ...ok.product, imageUrl: image } }}
        onOpen={() => {}}
      />
    </div>
  ),
};
