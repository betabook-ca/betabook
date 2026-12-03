import type { Meta, StoryObj } from "@storybook/react-vite";

import { StoryPage } from "@/stories/fixtures/story-layout";

import { PublicClimbList } from "./public-climb-list";

const meta = {
  title: "Components/Climbs/Public names",
  component: PublicClimbList,
  decorators: [
    (Story) => (
      <StoryPage title="Public climbs">
        <Story />
      </StoryPage>
    ),
  ],
  args: {
    areaId: -1,
    query: "",
    initial: {
      climbs: [
        {
          id: -1,
          name: "Cedar Arete",
          areaId: -1,
          areaName: "Cedar Grove",
          grade: 5,
          type: "boulder",
          description: "A clean arete.",
          brokenOn: null,
          avgRating: 4.2,
          sendCount: 37,
        },
        {
          id: -2,
          name: "Long Traverse Across the Cedar Grove Boulders",
          grade: 3,
          type: "boulder",
          description: null,
          brokenOn: null,
          areaId: -1,
          areaName: "Cedar Grove",
          avgRating: null,
          sendCount: 0,
        },
      ],
      areaBreadcrumbs: { [-1]: [{ id: -2, name: "North Woods" }] },
      hasNextPage: false,
    },
  },
} satisfies Meta<typeof PublicClimbList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const NamesOnly: Story = {};
export const BrokenClimb: Story = {
  args: {
    initial: {
      climbs: [
        {
          id: -3,
          name: "Snapped Flake",
          areaId: -1,
          areaName: "Cedar Grove",
          grade: 4,
          type: "boulder",
          description: null,
          brokenOn: "2026-05-01",
          avgRating: 3.5,
          sendCount: 12,
        },
      ],
      areaBreadcrumbs: { [-1]: [{ id: -2, name: "North Woods" }] },
      hasNextPage: false,
    },
  },
};
export const Empty: Story = {
  args: { initial: { climbs: [], areaBreadcrumbs: {}, hasNextPage: false } },
};
