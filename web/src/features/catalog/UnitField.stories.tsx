import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { UnitField } from "./UnitField";

function Controlled({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  return <UnitField value={value} onChange={setValue} />;
}

const meta: Meta<typeof Controlled> = {
  title: "features/UnitField",
  component: Controlled,
  decorators: [
    (Story) => (
      <div className="max-w-sm bg-ground p-5">
        <Story />
      </div>
    ),
  ],
};
export default meta;

type S = StoryObj<typeof Controlled>;

export const Default: S = { args: { initial: "個" } };
export const FreeInput: S = { args: { initial: "パック" } };
