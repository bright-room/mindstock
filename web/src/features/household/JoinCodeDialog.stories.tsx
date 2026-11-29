import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { ApiError } from "../../api/client";
import type { FakeRoute } from "../../testing/fakeApi";
import { withApi } from "../../testing/StoryProviders";
import { JoinCodeDialog } from "./JoinCodeDialog";

const meta: Meta<typeof JoinCodeDialog> = {
  title: "features/JoinCodeDialog",
  component: JoinCodeDialog,
  args: { open: true, onClose: () => {}, onJoined: () => {} },
};
export default meta;

type S = StoryObj<typeof JoinCodeDialog>;

function preview(route: FakeRoute) {
  return withApi({ GET: { "/api/invitations/{code}": route } });
}

async function typeCode(code: string) {
  const dialog = within(await within(document.body).findByRole("dialog"));
  await userEvent.type(dialog.getByLabelText("招待コード"), code);
}

export const Default: S = { decorators: [preview(() => ({ data: {} }))] };
export const Previewed: S = {
  decorators: [preview(() => ({ data: { householdName: "実家", role: "member" } }))],
  play: () => typeCode("K7M2PQ"),
};
export const InvalidCode: S = {
  decorators: [preview(() => Promise.reject(new ApiError(404, "not_found", "not found")))],
  play: () => typeCode("K7M2PQ"),
};
export const ExpiredCode: S = {
  decorators: [preview(() => Promise.reject(new ApiError(409, "conflict", "expired")))],
  play: () => typeCode("K7M2PQ"),
};
