import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { failingRoute, type FakeRoutes } from "../../testing/fakeApi";
import { familyHousehold, session } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { SettingsPage } from "./SettingsPage";

function routes(myRole: "owner" | "member" | "viewer", extra: FakeRoutes = {}): FakeRoutes {
  return {
    ...extra,
    GET: {
      "/api/households": () => ({ data: { households: [{ ...familyHousehold, myRole }] } }),
      "/api/session": () => ({ data: session }),
    },
  };
}

const meta: Meta<typeof SettingsPage> = {
  title: "features/SettingsPage",
  component: SettingsPage,
  args: { onSignedOut: () => {}, onOpenProductMaster: () => {}, onOpenArchived: () => {} },
  decorators: [
    (Story) => (
      <div className="min-h-screen bg-ground">
        <Story />
      </div>
    ),
  ],
};
export default meta;

type S = StoryObj<typeof SettingsPage>;

export const Owner: S = { decorators: [withApi(routes("owner"))] };
export const Viewer: S = { decorators: [withApi(routes("viewer"))] };
// 世帯名の保存が失敗した状態を play で再現する
export const SaveFailed: S = {
  decorators: [withApi(routes("owner", { PATCH: { "/api/households/{householdId}": failingRoute } }))],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "世帯名を変更" }));
    const dialog = within(await within(document.body).findByRole("dialog"));
    await userEvent.type(dialog.getByLabelText("世帯名"), "あ");
    await userEvent.click(dialog.getByRole("button", { name: "保存" }));
  },
};
