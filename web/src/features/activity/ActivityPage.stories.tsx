import type { Meta, StoryObj } from "@storybook/react-vite";
import { failingRoute, type FakeRoute, type FakeRoutes } from "../../testing/fakeApi";
import { activity, households } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { ActivityPage } from "./ActivityPage";

function routes(route: FakeRoute): FakeRoutes {
  return { GET: { "/api/households/{householdId}/activity": route } };
}

const meta: Meta<typeof ActivityPage> = {
  title: "features/ActivityPage",
  component: ActivityPage,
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

type S = StoryObj<typeof ActivityPage>;

export const Default: S = {
  decorators: [withApi(routes(() => ({ data: { entries: activity } })))],
};
export const Empty: S = { decorators: [withApi(routes(() => ({ data: { entries: [] } })))] };
export const Failed: S = { decorators: [withApi(routes(failingRoute))] };
