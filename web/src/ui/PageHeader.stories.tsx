import type { Meta, StoryObj } from "@storybook/react-vite";
import { Bell, Settings } from "lucide-react";
import { IconButton } from "./IconButton";
import { PageHeader } from "./PageHeader";

const meta: Meta<typeof PageHeader> = { title: "ui/PageHeader", component: PageHeader };
export default meta;

export const Stock: StoryObj<typeof PageHeader> = {
  render: () => (
    <div className="min-h-64 bg-ground">
      <PageHeader
        title="在庫"
        household={{ name: "わが家", onClick: () => {} }}
        actions={
          <IconButton label="お知らせ" tone="onBand">
            <Bell aria-hidden="true" className="size-5" />
          </IconButton>
        }
      >
        <div className="rounded-card bg-white/16 p-4 text-sm">サマリカードの差し込み先</div>
      </PageHeader>
    </div>
  ),
};

export const WithBack: StoryObj<typeof PageHeader> = {
  render: () => (
    <div className="min-h-64 bg-ground">
      <PageHeader
        title="商品"
        onBack={() => {}}
        actions={
          <IconButton label="設定" tone="onBand">
            <Settings aria-hidden="true" className="size-5" />
          </IconButton>
        }
      />
    </div>
  ),
};

export const TitleOnly: StoryObj<typeof PageHeader> = {
  render: () => (
    <div className="min-h-64 bg-ground">
      <PageHeader title="買い物" />
    </div>
  ),
};
