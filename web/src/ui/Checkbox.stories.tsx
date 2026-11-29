import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Checkbox } from "./Checkbox";

const meta: Meta<typeof Checkbox> = { title: "ui/Checkbox", component: Checkbox };
export default meta;

function Demo({ initial = false }: { initial?: boolean }) {
  const [checked, setChecked] = useState(initial);
  return (
    <div className="bg-ground p-4">
      <Checkbox checked={checked} onCheckedChange={setChecked} label="牛乳" />
    </div>
  );
}

export const Default: StoryObj<typeof Checkbox> = { render: () => <Demo /> };
export const Checked: StoryObj<typeof Checkbox> = { render: () => <Demo initial /> };
