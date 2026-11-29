import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { failingRoute, pendingRoute, type FakeRoute, type FakeRoutes } from "../../testing/fakeApi";
import { households, productWithImage, session, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { ProductMasterPage } from "./ProductMasterPage";

function routes(stocksRoute: FakeRoute): FakeRoutes {
  return {
    GET: {
      "/api/households": () => ({ data: { households } }),
      "/api/session": () => ({ data: session }),
      "/api/households/{householdId}/stocks": stocksRoute,
    },
  };
}

const withImage = stocks.map((s, i) => (i === 3 ? { ...s, product: productWithImage } : s));

const meta: Meta<typeof ProductMasterPage> = {
  title: "features/ProductMasterPage",
  component: ProductMasterPage,
  args: { onBack: () => {}, onAddProduct: () => {} },
  decorators: [
    (Story) => (
      <div className="min-h-screen bg-ground">
        <Story />
      </div>
    ),
  ],
};
export default meta;

type S = StoryObj<typeof ProductMasterPage>;

export const Default: S = {
  decorators: [withApi(routes(() => ({ data: { stocks: withImage } })))],
};
export const Empty: S = { decorators: [withApi(routes(() => ({ data: { stocks: [] } })))] };
export const Loading: S = { decorators: [withApi(routes(pendingRoute))] };
export const Failed: S = { decorators: [withApi(routes(failingRoute))] };
// 行を押して設定ダイアログを開いた状態
export const EditOpen: S = {
  decorators: [withApi(routes(() => ({ data: { stocks: withImage } })))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: /トイレットペーパー/ }));
  },
};
