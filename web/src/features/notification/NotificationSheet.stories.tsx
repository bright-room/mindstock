import type { Meta, StoryObj } from "@storybook/react-vite";
import { households, stocks } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { NotificationSheet } from "./NotificationSheet";

const STOCKS_PATH = "/api/households/{householdId}/stocks";

const meta: Meta<typeof NotificationSheet> = {
  title: "features/NotificationSheet",
  component: NotificationSheet,
  args: {
    open: true,
    householdId: households[0].id,
    onClose: () => {},
    onOpenProduct: () => {},
  },
};
export default meta;

type S = StoryObj<typeof NotificationSheet>;

export const WithAlerts: S = {
  decorators: [withApi({ GET: { [STOCKS_PATH]: () => ({ data: { stocks } }) } })],
};
export const None: S = {
  decorators: [
    withApi({
      GET: {
        [STOCKS_PATH]: () => ({
          data: { stocks: stocks.filter((s) => s.status === "ok" && s.forecastDays === undefined) },
        }),
      },
    }),
  ],
};
