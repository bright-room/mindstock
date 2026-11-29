import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { failingRoute, type FakeRoute, type FakeRoutes } from "../../testing/fakeApi";
import { households, session, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { ShoppingPage } from "./ShoppingPage";

function routes(stocksRoute: FakeRoute): FakeRoutes {
  return {
    GET: {
      "/api/households": () => ({ data: { households } }),
      "/api/session": () => ({ data: session }),
      "/api/households/{householdId}/stocks": stocksRoute,
    },
  };
}

// 在庫不足の 3 件 + 自分で追加(wanted)の 1 件
const withWanted = stocks.map((s, i) =>
  i === 3 ? { ...s, wanted: true, need: "wanted" as const } : s,
);
const loaded = routes(() => ({ data: { stocks: withWanted } }));

const meta: Meta<typeof ShoppingPage> = {
  title: "features/ShoppingPage",
  component: ShoppingPage,
  args: { householdId: households[0].id, onOpenProduct: () => {} },
  decorators: [
    (Story) => (
      <div className="min-h-screen bg-ground">
        <Story />
      </div>
    ),
  ],
};
export default meta;

type S = StoryObj<typeof ShoppingPage>;

export const Default: S = { decorators: [withApi(loaded)] };
export const Empty: S = {
  decorators: [
    withApi(routes(() => ({ data: { stocks: stocks.filter((s) => s.status === "ok") } }))),
  ],
};
export const Failed: S = { decorators: [withApi(routes(failingRoute))] };
export const Viewer: S = {
  args: { householdId: households[1].id },
  decorators: [withApi(loaded)],
};
// 1 件チェックした状態を play で再現する
export const PartlyChecked: S = {
  decorators: [withApi(loaded)],
  play: async ({ canvasElement }) => {
    const box = await within(canvasElement).findByRole("checkbox", { name: "牛乳" });
    await userEvent.click(box);
  },
};
