import type { Meta, StoryObj } from "@storybook/react-vite";
import { Plus } from "lucide-react";
import { Button } from "./Button";

const variants = ["primary", "secondary", "ghost", "danger"] as const;

const meta: Meta<typeof Button> = { title: "ui/Button", component: Button };
export default meta;

export const Variants: StoryObj<typeof Button> = {
  render: () => (
    <div className="grid grid-cols-4 items-center gap-4 bg-ground p-4">
      {variants.map((variant) => (
        <div key={variant} className="flex flex-col items-start gap-3">
          <Button variant={variant} icon={<Plus aria-hidden="true" className="size-5" />}>
            通常
          </Button>
          <Button variant={variant} disabled>
            disabled
          </Button>
          <Button variant={variant} loading>
            loading
          </Button>
          <Button variant={variant} size="sm">
            小さい
          </Button>
        </div>
      ))}
    </div>
  ),
};
