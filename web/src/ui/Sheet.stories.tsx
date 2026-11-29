import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "./Button";
import { Sheet } from "./Sheet";

const meta: Meta<typeof Sheet> = { title: "ui/Sheet", component: Sheet };
export default meta;

function LongSheet() {
  const [open, setOpen] = useState(true);
  return (
    <div className="bg-ground p-4">
      <Button onClick={() => setOpen(true)}>開く</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="お知らせ" description="最近のできごとです。">
        <ul className="flex flex-col gap-3">
          {Array.from({ length: 30 }, (_, index) => (
            <li key={index} className="rounded-row bg-tint p-3 text-sm">
              お知らせ {index + 1}
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}

export const 長い中身: StoryObj<typeof Sheet> = { render: () => <LongSheet /> };
