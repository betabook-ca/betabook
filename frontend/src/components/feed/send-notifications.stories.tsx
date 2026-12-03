import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";

import { feedDays, feedEdgeDays } from "@/stories/fixtures/feed";
import { feedStoryClimbs } from "@/stories/fixtures/feed-climbs";
import { Example, StoryPage } from "@/stories/fixtures/story-layout";

import { FeedTimeline } from "./feed-timeline";

const logs = [
  { climb: feedStoryClimbs[1], date: "2026-11-27" },
  { climb: feedStoryClimbs[0], date: "2026-11-23" },
  { climb: feedStoryClimbs[2], date: "2026-11-22" },
  { climb: { ...feedStoryClimbs[0], climbId: 4, climbName: "Iron Man" }, date: "2026-11-21" },
];
const sample = feedDays[0];
const sends = logs.map(({ climb, date }, i) => ({
  ...sample,
  name: "Sam",
  userId: "sam",
  date,
  sends: 1,
  sessions: 0,
  repeats: 0,
  goals: 0,
  training: 0,
  activities: [
    {
      ...sample.activities[0],
      ...climb,
      id: 101 + i,
      kind: "send" as const,
      ascentStyle: "flash" as const,
      companions: [],
      body: null,
      photos: [],
    },
  ],
}));

const variations = [
  { label: "First send", title: "Sam sent Pine Slab", body: "Tap to view the send." },
  {
    label: "Second send · silent update",
    title: "Sam logged 2 sends",
    body: "Pine Slab and Cedar Arete",
  },
  {
    label: "Third send · silent update",
    title: "Sam logged 3 sends",
    body: "Pine Slab, Cedar Arete, and Birch Wall",
  },
  {
    label: "Fourth send · silent update",
    title: "Sam logged 4 sends",
    body: "Pine Slab, Cedar Arete, and 2 more",
  },
];

const newerActivity = feedEdgeDays
  .filter((day) => day.date === feedEdgeDays[0].date)
  .map((day) => ({ ...day, date: "2026-11-28" }));

const surroundingActivity = feedDays.map((day) => ({
  ...day,
  date: day.date === "2026-09-13" ? "2026-11-27" : "2026-11-20",
}));

function Preview({ initial }: { initial: number }) {
  const [anchorEnabled, setAnchorEnabled] = useState(initial === 0);
  const [count, setCount] = useState(initial);
  if (count) {
    const days = [...newerActivity, ...surroundingActivity, ...sends.slice(0, count)].sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    return (
      <StoryPage title="Feed">
        {initial > 0 && !anchorEnabled && (
          <button
            type="button"
            className="self-start text-sm text-accent"
            onClick={() => setAnchorEnabled(true)}
          >
            Open Sam’s send notification
          </button>
        )}
        <FeedTimeline
          days={days}
          view="all"
          focusSend={anchorEnabled ? sends[0].activities[0].id : null}
          links={false}
        />
      </StoryPage>
    );
  }
  return (
    <StoryPage
      title="Send notifications"
      description="On Nov 28, 2026, Sam logs Pine Slab at 10:00 am (sent Nov 27) and Cedar Arete at 10:05 am (sent Nov 23). Tap the two-send notification to see where it lands."
    >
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
  component: StoryPage,
  parameters: { fullWidth: true },
} satisfies Meta<typeof StoryPage>;
export default meta;
type Story = StoryObj;

export const PushVariations: Story = { render: () => <Preview initial={0} /> };
export const AnchoredFeed: Story = { render: () => <Preview initial={4} /> };
