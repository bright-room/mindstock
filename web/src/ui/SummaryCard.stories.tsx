import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { SummaryCard } from "./SummaryCard";

const meta: Meta<typeof SummaryCard> = { title: "ui/SummaryCard", component: SummaryCard };
export default meta;

const onBand = (children: ReactNode) => <div className="bg-band p-5">{children}</div>;

export const Needed: StoryObj<typeof SummaryCard> = {
  render: () =>
    onBand(
      <SummaryCard needCount={3} outCount={1} lowCount={2} wantCount={0} onClick={() => {}} />,
    ),
};

export const WithWanted: StoryObj<typeof SummaryCard> = {
  render: () =>
    onBand(
      <SummaryCard needCount={4} outCount={1} lowCount={2} wantCount={1} onClick={() => {}} />,
    ),
};

export const Enough: StoryObj<typeof SummaryCard> = {
  render: () =>
    onBand(
      <SummaryCard needCount={0} outCount={0} lowCount={0} wantCount={0} onClick={() => {}} />,
    ),
};
