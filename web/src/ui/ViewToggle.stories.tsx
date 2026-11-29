import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { ViewToggle } from "./ViewToggle";

const meta: Meta<typeof ViewToggle> = { title: "ui/ViewToggle", component: ViewToggle };
export default meta;

function Demo() {
  const [value, setValue] = useState<"list" | "grid">("list");
  return (
    <div className="bg-ground p-4">
      <ViewToggle value={value} onChange={setValue} />
    </div>
  );
}

export const Interactive: StoryObj<typeof ViewToggle> = { render: () => <Demo /> };
