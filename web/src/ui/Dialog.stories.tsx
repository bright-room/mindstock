import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

const meta: Meta<typeof Dialog> = { title: "ui/Dialog", component: Dialog };
export default meta;

function WithActions() {
  const [open, setOpen] = useState(true);
  return (
    <div className="bg-ground p-4">
      <Button onClick={() => setOpen(true)}>開く</Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="世帯を退出しますか"
        description="退出すると、この世帯の在庫は見られなくなります。"
        actions={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              キャンセル
            </Button>
            <Button variant="danger" onClick={() => setOpen(false)}>
              退出する
            </Button>
          </>
        }
      >
        <p className="text-sm">もう一度参加するには、招待が必要です。</p>
      </Dialog>
    </div>
  );
}

export const 操作あり: StoryObj<typeof Dialog> = { render: () => <WithActions /> };
