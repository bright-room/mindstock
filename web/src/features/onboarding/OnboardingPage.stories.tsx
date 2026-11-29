import type { Meta, StoryObj } from "@storybook/react-vite";
import { withApi } from "../../testing/StoryProviders";
import { OnboardingPage } from "./OnboardingPage";

const meta: Meta<typeof OnboardingPage> = {
  title: "features/OnboardingPage",
  component: OnboardingPage,
  args: { onFinished: () => {} },
  decorators: [withApi({})],
  parameters: { layout: "fullscreen" },
};
export default meta;

// 登録の失敗は画面内ではなくお知らせ(Toast)で伝えるので、Story は最初のステップだけ。
export const Default: StoryObj<typeof OnboardingPage> = {};
