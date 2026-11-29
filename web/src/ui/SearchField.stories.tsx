import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { SearchField } from "./SearchField";

const meta: Meta<typeof SearchField> = { title: "ui/SearchField", component: SearchField };
export default meta;

function Demo() {
  const [value, setValue] = useState("");
  return (
    <div className="max-w-sm bg-ground p-4">
      <SearchField value={value} onChange={setValue} placeholder="在庫を検索" />
    </div>
  );
}

export const Default: StoryObj<typeof SearchField> = { render: () => <Demo /> };
