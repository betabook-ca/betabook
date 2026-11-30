import type { CompanionOption } from "@/lib/journal-companions";
import type { TripSummary } from "@/lib/logbook-types";

/** A fixed "today" so the status chips are the same in every render of these
 * stories — `new Date()` here would make "Upcoming" flip to "On now" on the
 * day the sample dates happen to arrive. */
export const TRIPS_TODAY = "2026-04-15";

export const tripSamples: TripSummary[] = [
  {
    id: 3,
    name: "Squamish, July 2026",
    description: "Two weeks in the Bakery and whatever the weather allows on the Chief.",
    albumUrl: null,
    startDate: "2026-07-04",
    endDate: "2026-07-18",
    entryCount: 0,
    sendCount: 0,
    dayCount: 0,
    hasNotes: 0,
    companions: [],
  },
  {
    id: 2,
    name: "Bishop, March 2026",
    description: "Buttermilks and the Happies.",
    albumUrl: null,
    startDate: "2026-03-10",
    endDate: "2026-03-20",
    entryCount: 14,
    sendCount: 9,
    dayCount: 7,
    hasNotes: 0,
    companions: [],
  },
  {
    id: 1,
    name: "A day at the Gunks",
    description: null,
    albumUrl: null,
    startDate: "2026-01-11",
    endDate: "2026-01-11",
    entryCount: 1,
    sendCount: 1,
    dayCount: 1,
    hasNotes: 0,
    companions: [],
  },
];

/** A trip whose window is open right now, for the "On now" chip. */
export const currentTrip: TripSummary = {
  id: 4,
  name: "Spring road trip",
  description: "Utah, then Nevada if the heat holds off.",
  albumUrl: null,
  startDate: "2026-04-01",
  endDate: "2026-04-30",
  entryCount: 6,
  sendCount: 3,
  dayCount: 4,
  hasNotes: 0,
  companions: [],
};

export const tripFriends: CompanionOption[] = [
  { id: "sam", name: "Sam Okafor", image: null },
  { id: "priya", name: "Priya Nair", image: null },
  { id: "jo", name: "Jordan Lee", image: null },
];

/** Matches friends by name prefix, like the API. */
export async function findTripFriends(query: string): Promise<CompanionOption[]> {
  return tripFriends.filter((friend) => friend.name.toLowerCase().startsWith(query.toLowerCase()));
}

/** A trip with tagged friends, as the owner sees it. */
export const tripWithFriends: TripSummary = {
  id: 2,
  name: "Bishop, March 2026",
  description: "Buttermilks and the Happies.",
  albumUrl: null,
  startDate: "2026-03-10",
  endDate: "2026-03-20",
  entryCount: 14,
  sendCount: 9,
  dayCount: 7,
  hasNotes: 1,
  companions: tripFriends.slice(0, 2).map((friend) => ({ ...friend, isSelf: false })),
};

export const TRIP_NOTES = `Ten days in the **Buttermilks** and the *Happies* with Sam and Priya. Two rest days for the storm, one for skin.

# Highlights

- Finally held the crux on Moon Slab
- First day out on volcanic tuff
- Sunrise session at the Peabodys

# Logistics

1. Camped at the Pit
2. Water and showers in town

# Next time

- [ ] Go back for the sit start
- [x] Book the same site

> Bring more tape than you think you need.

[Topo and approach notes](https://example.com/guides/bishop)`;

type MarkdownNode = {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  tagName?: string;
  properties?: Record<string, unknown>;
};

/** Constructs underline elements from exact, balanced inline markers. All
 * other raw nodes still go through ReactMarkdown's escaping path. */
function rehypeTripUnderline() {
  function transform(node: MarkdownNode) {
    if (!node.children) return;
    const groups: MarkdownNode[][] = [[]];
    for (const child of node.children) {
      const current = groups[groups.length - 1];
      if (child.type === "raw" && child.value === "<u>") {
        groups.push([]);
      } else if (child.type === "raw" && child.value === "</u>" && groups.length > 1) {
        groups.pop();
        groups[groups.length - 1].push({
          type: "element",
          tagName: "u",
          properties: {},
          children: current,
        });
      } else {
        transform(child);
        current.push(child);
      }
    }
    while (groups.length > 1) {
      const unclosed = groups.pop() ?? [];
      groups[groups.length - 1].push({ type: "raw", value: "<u>" }, ...unclosed);
    }
    node.children = groups[0];
  }
  return transform;
}

export const TRIP_REHYPE_PLUGINS = [rehypeTripUnderline];
