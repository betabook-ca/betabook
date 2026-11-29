import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";

import { feedDays } from "@/stories/fixtures/feed";
import { feedStoryClimbs } from "@/stories/fixtures/feed-climbs";
import { Example, StoryPage } from "@/stories/fixtures/story-layout";

import { FeedTimeline } from "./feed-timeline";
import { FeedToolbar } from "./feed-toolbar";

const climbs = [...feedStoryClimbs, { ...feedStoryClimbs[0], climbId: 4, climbName: "Iron Man" }];
const dates = ["2026-09-13", "2026-09-13", "2026-09-12", "2026-09-11"];
const sample = feedDays[0];
const sends = climbs.map((climb, i) => ({
  ...sample,
  name: "Sam",
  userId: "sam",
  date: dates[i],
  sends: 1,
  sessions: 0,
  repeats: 0,
  goals: 0,
  training: 0,
  activities: [
    {
      ...sample.activities[0],
      ...climb,
      id: i + 1,
      kind: "send" as const,
      ascentStyle: "flash" as const,
      companions: [],
      body: null,
      photos: [],
    },
  ],
}));

const variations = [
  { label: "First send", title: "Sam sent Cedar Arete", body: "Tap to view the send." },
  {
    label: "Second send · silent update",
    title: "Sam logged 2 sends",
    body: "Cedar Arete and Pine Slab",
  },
  {
    label: "Third send · silent update",
    title: "Sam logged 3 sends",
    body: "Cedar Arete, Pine Slab, and Birch Wall",
  },
  {
    label: "Fourth send · silent update",
    title: "Sam logged 4 sends",
    body: "Cedar Arete, Pine Slab, and 2 more",
  },
];

function batchDays(count: number) {
  const days: typeof sends = [];
  for (const send of sends.slice(0, count)) {
    const previous = days.at(-1);
    if (previous?.date === send.date) {
      previous.activities.push(...send.activities);
      previous.sends += 1;
    } else days.push({ ...send, activities: [...send.activities] });
  }
  return days;
}

function Preview({ initial }: { initial: number }) {
  const [count, setCount] = useState(initial);
  if (count === -1)
    return (
      <StoryPage title="Feed">
        <FeedTimeline days={feedDays} view="all" links={false} />
      </StoryPage>
    );
  if (count)
    return (
      <StoryPage title="Feed">
        <FeedToolbar>
          <button type="button" className="text-sm text-accent" onClick={() => setCount(-1)}>
            View full Feed
          </button>
        </FeedToolbar>
        <FeedTimeline days={batchDays(count)} view="sends" links={false} />
      </StoryPage>
    );
  return (
    <StoryPage title="Send notifications">
      {variations.map(({ label, title, body }, i) => (
        <Example key={label} title={label}>
          <button
            type="button"
            onClick={() => setCount(i + 1)}
            className="flex w-full max-w-sm items-center gap-3 rounded-panel bg-surface p-4 text-left shadow-sm"
          >
            <img src="/branding/app-icon-192.png" alt="" className="size-10 rounded-lg" />
            <span>
              <span className="block text-xs text-muted">Betabook</span>
              <strong className="block">{title}</strong>
              {body}
            </span>
          </button>
        </Example>
      ))}
    </StoryPage>
  );
}

const meta = {
  title: "Patterns/Community/Send notifications",
  parameters: { fullWidth: true },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const PushVariations: Story = { render: () => <Preview initial={0} /> };
export const FilteredFeed: Story = { render: () => <Preview initial={4} /> };
