import type { Meta, StoryObj } from "@storybook/react-vite";
import { familyHousehold } from "../../testing/samples";
import { withApi } from "../../testing/StoryProviders";
import { MemberDialog } from "./MemberDialog";

const meta: Meta<typeof MemberDialog> = {
  title: "features/MemberDialog",
  component: MemberDialog,
  args: { open: true, household: familyHousehold, member: familyHousehold.members[1], onClose: () => {} },
  decorators: [withApi({})],
};
export default meta;

type S = StoryObj<typeof MemberDialog>;

// 世帯のオーナーが、編集できるメンバーを見ている
export const OwnerViewing: S = {};
export const OwnerMember: S = { args: { member: familyHousehold.members[0] } };
// 閲覧のみのメンバーが、他のメンバーを見ている
export const ViewerViewing: S = {
  args: { household: { ...familyHousehold, myRole: "viewer" } },
};
