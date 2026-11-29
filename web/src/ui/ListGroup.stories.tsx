import type { Meta, StoryObj } from "@storybook/react-vite";
import { ChevronRight } from "lucide-react";
import { Avatar } from "./Avatar";
import { ListGroup, ListRow } from "./ListGroup";

const meta: Meta<typeof ListGroup> = { title: "ui/ListGroup", component: ListGroup };
export default meta;

export const Default: StoryObj<typeof ListGroup> = {
  render: () => (
    <div className="bg-ground p-4">
      <ListGroup title="メンバー">
        <ListRow leading={<Avatar name="たろう" size={40} />} title="たろう" subtitle="オーナー" />
        <ListRow
          leading={<Avatar name="はなこ" size={40} />}
          title="はなこ"
          subtitle="閲覧のみ"
          trailing={<ChevronRight aria-hidden="true" className="size-5 text-ink-sub" />}
          onClick={() => {}}
        />
      </ListGroup>
    </div>
  ),
};
