import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { QuantityStepper } from "./QuantityStepper";

const meta: Meta<typeof QuantityStepper> = {
  title: "ui/QuantityStepper",
  component: QuantityStepper,
};
export default meta;

function Demo() {
  const [value, setValue] = useState(1);
  return (
    <div className="bg-ground p-4">
      <QuantityStepper value={value} min={0} onChange={setValue} />
    </div>
  );
}

export const Interactive: StoryObj<typeof QuantityStepper> = { render: () => <Demo /> };
