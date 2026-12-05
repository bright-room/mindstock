import type { Decorator, Meta, StoryObj } from "@storybook/react-vite";
import { failingRoute, pendingRoute, type FakeRoute, type FakeRoutes } from "../../testing/fakeApi";
import { households, session, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { StockHomePage } from "./StockHomePage";

const STOCKS_PATH = "/api/households/{householdId}/stocks";

function routes(stocksRoute: FakeRoute): FakeRoutes {
  return {
    GET: {
      "/api/households": () => ({ data: { households } }),
      "/api/session": () => ({ data: session }),
      [STOCKS_PATH]: stocksRoute,
    },
  };
}

const loaded = routes(() => ({ data: { stocks } }));

const view =
  (v: "grid" | "list"): Decorator =>
  (Story) => {
    try {
      localStorage.setItem("mindstock.stock_view.v1", v);
    } catch {
      // 保存できなくても Story は描ける
    }
    return <Story />;
  };

const meta: Meta<typeof StockHomePage> = {
  title: "features/StockHomePage",
  component: StockHomePage,
  args: {
    householdId: households[0].id,
    onOpenProduct: () => {},
    onAddProduct: () => {},
    onOpenShopping: () => {},
    onScanUnknown: () => {},
  },
  decorators: [
    (Story) => (
      <div className="min-h-screen bg-ground">
        <Story />
      </div>
    ),
  ],
};
export default meta;

type S = StoryObj<typeof StockHomePage>;

export const Grid: S = { decorators: [withApi(loaded), view("grid")] };
export const List: S = { decorators: [withApi(loaded), view("list")] };
export const Viewer: S = {
  args: { householdId: households[1].id },
  decorators: [withApi(loaded), view("list")],
};
export const Empty: S = {
  decorators: [withApi(routes(() => ({ data: { stocks: [] } }))), view("list")],
};
export const Loading: S = { decorators: [withApi(routes(pendingRoute)), view("list")] };
export const Failed: S = { decorators: [withApi(routes(failingRoute)), view("list")] };
export const LongName: S = {
  decorators: [
    withApi(
      routes(() => ({
        data: {
          stocks: [
            {
              ...stocks[1],
              product: {
                ...stocks[1].product,
                name: "とても長い商品名のトイレットペーパー超吸収ダブル十二ロール入り",
              },
            },
            ...stocks.slice(2),
          ],
        },
      })),
    ),
    view("grid"),
  ],
};
