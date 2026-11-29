import type { Meta, StoryObj } from "@storybook/react-vite";
import { stocks } from "../testing/samples";
import { StockRow } from "./StockRow";

const meta: Meta<typeof StockRow> = { title: "ui/StockRow", component: StockRow };
export default meta;

const [out, low, ok] = [stocks[0], stocks[1], stocks[3]];
const longName = "とても長い商品名のトイレットペーパー超吸収ダブル十二ロール入り";
const image =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='40' height='40'><rect width='40' height='40' fill='%23E8833A'/></svg>";

export const States: StoryObj<typeof StockRow> = {
  render: () => (
    <div className="flex flex-col gap-2 bg-ground p-5">
      <StockRow stock={out} onOpen={() => {}} />
      <StockRow stock={low} onOpen={() => {}} />
      <StockRow stock={ok} onOpen={() => {}} />
    </div>
  ),
};

export const LongName: StoryObj<typeof StockRow> = {
  render: () => (
    <div className="flex flex-col gap-2 bg-ground p-5">
      <StockRow
        stock={{ ...low, product: { ...low.product, name: longName } }}
        onOpen={() => {}}
      />
    </div>
  ),
};

export const WithImage: StoryObj<typeof StockRow> = {
  render: () => (
    <div className="flex flex-col gap-2 bg-ground p-5">
      <StockRow
        stock={{ ...ok, product: { ...ok.product, imageUrl: image } }}
        onOpen={() => {}}
      />
    </div>
  ),
};
