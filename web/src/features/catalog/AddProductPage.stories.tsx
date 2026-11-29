import type { Meta, StoryObj } from "@storybook/react-vite";
import { userEvent, within } from "storybook/test";
import { failingRoute, type FakeRoutes } from "../../testing/fakeApi";
import { catalogItems, households, session } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { AddProductPage } from "./AddProductPage";

function routes(post: FakeRoutes["POST"] = {}): FakeRoutes {
  return {
    GET: {
      "/api/households": () => ({ data: { households } }),
      "/api/session": () => ({ data: session }),
      "/api/catalog/items": () => ({ data: { items: catalogItems } }),
    },
    POST: post,
  };
}

const meta: Meta<typeof AddProductPage> = {
  title: "features/AddProductPage",
  component: AddProductPage,
  args: { householdId: households[0].id, onBack: () => {}, onDone: () => {} },
  decorators: [
    (Story) => (
      <div className="min-h-screen bg-ground">
        <Story />
      </div>
    ),
  ],
};
export default meta;

type S = StoryObj<typeof AddProductPage>;

// 検索語を入れる前
export const Default: S = { decorators: [withApi(routes())] };

// 検索語を入れて候補が出た状態
export const SearchResults: S = {
  decorators: [withApi(routes())],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText("商品を検索"), "緑茶");
    await canvas.findByText("緑茶 500ml");
  },
};

// 商品マスタの商品を選んで採用フォームを開いた状態
export const AdoptForm: S = {
  decorators: [withApi(routes())],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText("商品を検索"), "緑茶");
    await userEvent.click(await canvas.findByText("緑茶 500ml"));
  },
};

// 見つからない商品をその場で追加する(独自追加)フォーム
export const CustomForm: S = {
  decorators: [withApi(routes())],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText("商品を検索"), "麦茶");
    await userEvent.click(await canvas.findByText("「麦茶」を世帯に追加"));
  },
};

// 採用の送信が失敗した状態を play で再現する
export const SaveFailed: S = {
  decorators: [
    withApi(routes({ "/api/households/{householdId}/products/adoptions": failingRoute })),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByLabelText("商品を検索"), "緑茶");
    await userEvent.click(await canvas.findByText("緑茶 500ml"));
    await userEvent.click(await canvas.findByRole("button", { name: "この世帯に採用する" }));
  },
};
