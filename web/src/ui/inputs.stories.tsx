import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Checkbox } from "./Checkbox";
import { QuantityStepper } from "./QuantityStepper";
import { RadioGroup } from "./RadioGroup";
import { SearchField } from "./SearchField";
import { TextField } from "./TextField";
import { ViewToggle } from "./ViewToggle";

const meta: Meta = { title: "ui/入力部品" };
export default meta;

export const TextFields: StoryObj = {
  render: () => (
    <div className="flex max-w-sm flex-col gap-4 bg-ground p-4">
      <TextField label="世帯名" placeholder="例: 野中家" />
      <TextField label="世帯名" error="入力してください" defaultValue="" />
      <TextField label="メモ" hint="任意" multiline />
    </div>
  ),
};

function RadioDemo() {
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

export const Radio: StoryObj = { render: () => <RadioDemo /> };

function MiscDemo() {
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState(false);
  const [view, setView] = useState<"list" | "grid">("list");
  const [qty, setQty] = useState(1);
  return (
    <div className="flex max-w-sm flex-col gap-4 bg-ground p-4">
      <SearchField value={search} onChange={setSearch} placeholder="在庫を検索" />
      <Checkbox checked={checked} onCheckedChange={setChecked} label="牛乳" />
      <ViewToggle value={view} onChange={setView} />
      <QuantityStepper value={qty} min={0} onChange={setQty} />
    </div>
  );
}

export const SearchCheckboxToggleStepper: StoryObj = { render: () => <MiscDemo /> };
