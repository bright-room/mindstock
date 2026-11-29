import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { BottomNav } from "./BottomNav";

const meta: Meta<typeof BottomNav> = { title: "ui/BottomNav", component: BottomNav };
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
    <div className="h-64 bg-ground">
      <BottomNav items={items} current={current} onSelect={setCurrent} />
    </div>
  );
}

export const Default: StoryObj<typeof BottomNav> = { render: () => <Demo /> };
