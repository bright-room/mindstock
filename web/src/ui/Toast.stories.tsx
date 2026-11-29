import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "./Button";
import { Toast } from "./Toast";

const meta: Meta<typeof Toast> = { title: "ui/Toast", component: Toast };
export default meta;

function Demo() {
  const [message, setMessage] = useState<string | null>("保存しました");
  return (
    <div className="h-64 bg-ground p-4">
      <Button onClick={() => setMessage("保存しました")}>通知を出す</Button>
      <Toast message={message} onClose={() => setMessage(null)} />
    </div>
  );
}

export const 通知: StoryObj<typeof Toast> = { render: () => <Demo /> };
