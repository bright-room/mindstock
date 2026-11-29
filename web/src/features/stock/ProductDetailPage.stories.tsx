import type { Meta, StoryObj } from "@storybook/react-vite";
import { failingRoute, pendingRoute, type FakeRoute, type FakeRoutes } from "../../testing/fakeApi";
import { households, movements, session, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { ProductDetailPage } from "./ProductDetailPage";

function routes(movementsRoute: FakeRoute, list = stocks): FakeRoutes {
  return {
    GET: {
      "/api/households": () => ({ data: { households } }),
      "/api/session": () => ({ data: session }),
      "/api/households/{householdId}/stocks": () => ({ data: { stocks: list } }),
      "/api/products/{productId}/movements": movementsRoute,
    },
  };
}

const loaded = routes(() => ({ data: { movements } }));

const meta: Meta<typeof ProductDetailPage> = {
  title: "features/ProductDetailPage",
  component: ProductDetailPage,
  args: {
    householdId: households[0].id,
    productId: stocks[1].product.id,
    onBack: () => {},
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

type S = StoryObj<typeof ProductDetailPage>;

export const Default: S = { decorators: [withApi(loaded)] };
export const Out: S = {
  args: { productId: stocks[0].product.id },
  decorators: [withApi(loaded)],
};
export const Wanted: S = {
  args: { productId: stocks[3].product.id },
  decorators: [
    withApi(
      routes(
        () => ({ data: { movements } }),
        stocks.map((s, i) => (i === 3 ? { ...s, wanted: true, need: "wanted" as const } : s)),
      ),
    ),
  ],
};
export const Viewer: S = {
  args: { householdId: households[1].id },
  decorators: [withApi(loaded)],
};
export const NoHistory: S = {
  decorators: [withApi(routes(() => ({ data: { movements: [] } })))],
};
export const HistoryLoading: S = { decorators: [withApi(routes(pendingRoute))] };
export const HistoryFailed: S = { decorators: [withApi(routes(failingRoute))] };
export const NotFound: S = {
  args: { productId: "00000000-0000-4000-8000-0000000009ff" },
  decorators: [withApi(loaded)],
};
