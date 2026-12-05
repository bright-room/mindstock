import type { Meta, StoryObj } from "@storybook/react-vite";
import { archivedProducts, households, session } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { ArchivedJanDialog } from "./ArchivedJanDialog";

const meta: Meta<typeof ArchivedJanDialog> = {
  title: "features/ArchivedJanDialog",
  component: ArchivedJanDialog,
  args: {
    product: archivedProducts[0],
    householdId: households[0].id,
    onClose: () => {},
    onRestored: () => {},
  },
  decorators: [
    withApi({
      GET: {
        "/api/households": () => ({ data: { households } }),
        "/api/session": () => ({ data: session }),
      },
    }),
  ],
};
export default meta;

type S = StoryObj<typeof ArchivedJanDialog>;

// オーナーは在庫に戻せる
export const Default: S = {};
// オーナー以外は戻せない
export const NotOwner: S = { args: { householdId: households[1].id } };
