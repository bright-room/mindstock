import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Sidebar } from "./Sidebar";

const meta: Meta<typeof Sidebar> = { title: "ui/Sidebar", component: Sidebar };
export default meta;

const items = [
  { to: "/", label: "在庫" },
  { to: "/shopping", label: "買い物" },
  { to: "/activity", label: "履歴" },
  { to: "/settings", label: "設定" },
];

function Demo() {
  const [current, setCurrent] = useState("/");
  return (
    <div className="h-96 bg-ground">
      <Sidebar
        householdName="わが家"
        onSwitchHousehold={() => {}}
        items={items}
        current={current}
        onSelect={setCurrent}
        onOpenNotifications={() => {}}
      />
    </div>
  );
}

export const Default: StoryObj<typeof Sidebar> = { render: () => <Demo /> };
