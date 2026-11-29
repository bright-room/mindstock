import type { Meta, StoryObj } from "@storybook/react-vite";
import { failingRoute, type FakeRoute } from "../../testing/fakeApi";
import { familyHousehold } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { InviteDialog } from "./InviteDialog";

const meta: Meta<typeof InviteDialog> = {
  title: "features/InviteDialog",
  component: InviteDialog,
  args: { open: true, household: familyHousehold, onClose: () => {} },
};
export default meta;

type S = StoryObj<typeof InviteDialog>;

function list(route: FakeRoute) {
  return withApi({ GET: { "/api/households/{householdId}/invitations": route } });
}

export const NoInvitations: S = { decorators: [list(() => ({ data: { invitations: [] } }))] };
export const WithInvitations: S = {
  decorators: [
    list(() => ({
      data: {
        invitations: [
          { code: "K7M2PQ", role: "member" },
          { code: "9XH4TA", role: "viewer" },
        ],
      },
    })),
  ],
};
export const LoadFailed: S = { decorators: [list(failingRoute)] };
