import type { Meta, StoryObj } from "@storybook/react-vite";
import { Loading, SessionError } from "./router";

const meta: Meta = {
  title: "app/BootScreens",
  parameters: { layout: "fullscreen" },
};
export default meta;

type S = StoryObj;

export const BootLoading: S = { render: () => <Loading /> };
export const BootSessionError: S = {
  render: () => <SessionError onRetry={() => {}} retrying={false} />,
};
export const BootSessionRetrying: S = {
  render: () => <SessionError onRetry={() => {}} retrying />,
};
