import type { Meta, StoryObj } from "@storybook/react-vite";
import { failingRoute, pendingRoute, type FakeRoute, type FakeRoutes } from "../../testing/fakeApi";
import { archivedProducts, households, session } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { ArchivedPage } from "./ArchivedPage";

function routes(productsRoute: FakeRoute): FakeRoutes {
  return {
    GET: {
      "/api/households": () => ({ data: { households } }),
      "/api/session": () => ({ data: session }),
      "/api/households/{householdId}/products": productsRoute,
    },
  };
}

const meta: Meta<typeof ArchivedPage> = {
  title: "features/ArchivedPage",
  component: ArchivedPage,
  args: { householdId: households[0].id, onBack: () => {} },
  decorators: [
    (Story) => (
      <div className="min-h-screen bg-ground">
        <Story />
      </div>
    ),
  ],
};
export default meta;

type S = StoryObj<typeof ArchivedPage>;

const loaded = routes(() => ({ data: { products: archivedProducts } }));

export const Default: S = { decorators: [withApi(loaded)] };
// owner 以外は復元できない
export const Viewer: S = { args: { householdId: households[1].id }, decorators: [withApi(loaded)] };
export const Empty: S = { decorators: [withApi(routes(() => ({ data: { products: [] } })))] };
export const Loading: S = { decorators: [withApi(routes(pendingRoute))] };
export const Failed: S = { decorators: [withApi(routes(failingRoute))] };
