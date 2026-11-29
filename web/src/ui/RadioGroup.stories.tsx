import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { RadioGroup } from "./RadioGroup";

const meta: Meta<typeof RadioGroup> = { title: "ui/RadioGroup", component: RadioGroup };
export default meta;

function Demo() {
  const [value, setValue] = useState<"member" | "owner">("member");
  return (
    <div className="max-w-sm bg-ground p-4">
      <RadioGroup
        label="権限"
        value={value}
        onChange={setValue}
        options={[
          { value: "member", label: "メンバー", description: "在庫の補充・消費ができます" },
          { value: "owner", label: "オーナー", description: "世帯の設定も変更できます" },
        ]}
      />
    </div>
  );
}

export const WithDescription: StoryObj<typeof RadioGroup> = { render: () => <Demo /> };
