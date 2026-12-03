import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { FeedDay, FeedPage } from "@/lib/community-types";

import { FeedList } from "./feed-list";

const boundary = vi.hoisted(() => ({
  fetch:
    vi.fn<
      (url: string, init?: RequestInit) => Promise<{ ok: boolean; json: () => Promise<FeedPage> }>
    >(),
  router: { refresh: vi.fn<() => void>(), replace: vi.fn<(href: string) => void>() },
  viewerId: "viewer",
}));
vi.mock("@/lib/api-client", () => ({ apiFetch: boundary.fetch }));
vi.mock("@/spa/lib/navigation", () => ({ useRouter: () => boundary.router }));
vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: boundary.viewerId } }, isPending: false }),
  },
}));

const day: FeedDay = {
  userId: "alex",
  name: "Alex",
  image: null,
  date: "2026-09-01",
  journalVisible: true,
  sends: 0,
  sessions: 1,
  repeats: 0,
  training: 0,
  goals: 0,
  activities: [
    {
      goalTitle: null,
      areaAncestors: [],
      id: 1,
      kind: "session",
      climbId: 12,
      climbName: "Quiet Arete",
      videos: null,
      climbType: "boulder",
      climbGrade: 5,
      reportedGrade: null,
      gradeFeel: null,
      ascentStyle: null,
      areaId: null,
      areaName: null,
      body: "Alex's note",
      companions: [{ id: "sam", name: "Sam", image: null, isSelf: false }],
      photos: [],
    },
  ],
};
const friend: FeedDay = {
  ...day,
  userId: "sam",
  name: "Sam",
  activities: [{ ...day.activities[0], id: 2, body: "Sam's note", companions: [] }],
};
const firstPage = { days: [day], hasMore: true };
beforeEach(() => {
  vi.clearAllMocks();
  boundary.viewerId = "viewer";
});

it("groups appended pages while keeping pagination cursors tied to the original days", async () => {
  const user = userEvent.setup();
  boundary.fetch
    .mockResolvedValueOnce({ ok: true, json: async () => ({ days: [friend], hasMore: true }) })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        days: [
          {
            ...day,
            date: "2026-08-31",
            activities: [{ ...day.activities[0], id: 3, body: "Older note" }],
          },
        ],
        hasMore: false,
      }),
    });
  render(<FeedList initialPage={firstPage} view="all" hasFriends viewerId="viewer" />);
  await user.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByText("Sam's note")).toBeVisible();
  expect(screen.getAllByRole("article")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByText("Older note")).toBeVisible();
  expect(screen.getByText("End of feed")).toBeVisible();
  expect(screen.getAllByRole("article")).toHaveLength(2);
  const cursors = boundary.fetch.mock.calls.map(([url]) =>
    JSON.parse(new URL(url, "https://betabook.test").searchParams.get("cursor") ?? "null"),
  );
  expect(cursors).toEqual([
    { version: 1, date: "2026-09-01", userId: "alex", view: "all" },
    { version: 1, date: "2026-09-01", userId: "sam", view: "all" },
  ]);
});

it("retains the visible feed on a page failure and retries the same cursor", async () => {
  const user = userEvent.setup();
  boundary.fetch
    .mockRejectedValueOnce(new Error("Offline"))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ days: [friend], hasMore: false }) });
  render(<FeedList initialPage={firstPage} view="all" hasFriends viewerId="viewer" />);
  await user.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByText("Couldn't load more — try again.")).toBeVisible();
  expect(screen.getByText("Alex's note")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Load more" }));
  expect(await screen.findByText("Sam's note")).toBeVisible();
  expect(boundary.fetch.mock.calls[0][0]).toBe(boundary.fetch.mock.calls[1][0]);
});

it("removes the old viewer's feed when the signed-in account changes", async () => {
  const { rerender } = render(
    <FeedList initialPage={firstPage} view="all" hasFriends viewerId="viewer" />,
  );
  expect(screen.getByText("Alex's note")).toBeVisible();
  boundary.viewerId = "different";
  rerender(<FeedList initialPage={firstPage} view="all" hasFriends viewerId="viewer" />);
  await waitFor(() => expect(screen.queryByText("Alex's note")).not.toBeInTheDocument());
  expect(screen.getByText("Your account changed. Refresh to see your feed.")).toBeVisible();
});

it("loads older pages until a linked date is on screen, then scrolls to it", async () => {
  const scrollIntoView = vi.fn<(options?: ScrollIntoViewOptions) => void>();
  Element.prototype.scrollIntoView = scrollIntoView;
  const older = {
    ...day,
    date: "2026-08-28",
    activities: [{ ...day.activities[0], id: 4, body: "Linked note" }],
  };
  boundary.fetch
    .mockResolvedValueOnce({ ok: true, json: async () => ({ days: [friend], hasMore: true }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ days: [older], hasMore: true }) });
  render(
    <FeedList
      initialPage={firstPage}
      view="all"
      hasFriends
      viewerId="viewer"
      focusDate="2026-08-28"
    />,
  );
  expect(await screen.findByText("Linked note")).toBeVisible();
  const section = screen.getByText("Linked note").closest("section");
  expect(section).toHaveAttribute("aria-current", "date");
  await waitFor(() => expect(section).toHaveFocus());
  expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  expect(boundary.fetch).toHaveBeenCalledTimes(2);
});

it("keeps a feed with an unavailable linked send on its first page", () => {
  boundary.fetch.mockResolvedValue({ ok: true, json: async () => ({ days: [], hasMore: false }) });
  render(
    <FeedList
      initialPage={firstPage}
      view="all"
      hasFriends
      viewerId="viewer"
      focusSend={99}
      focusDate="2026-08-01"
    />,
  );
  expect(screen.getByText("Alex's note")).toBeVisible();
  expect(boundary.fetch).not.toHaveBeenCalled();
});

it("reaches a visible linked send beyond five older pages", async () => {
  Element.prototype.scrollIntoView = vi.fn<() => void>();
  for (let i = 0; i < 6; i += 1) {
    const target = i === 5;
    const activity = target
      ? { ...day.activities[0], id: 99, kind: "send" as const, body: "Linked ascent" }
      : { ...day.activities[0], id: i + 2, body: `Older note ${i + 1}` };
    const older = { ...day, date: `2026-08-${31 - i}`, activities: [activity] };
    boundary.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ days: [older], hasMore: true }),
    });
  }
  const initialPage = { ...firstPage, focusSend: { id: 99, date: "2026-08-26" } };
  render(
    <FeedList
      initialPage={initialPage}
      view="all"
      hasFriends
      viewerId="viewer"
      focusSend={99}
      focusDate="2026-08-30"
    />,
  );
  expect(await screen.findByText("Linked ascent")).toBeVisible();
  expect(screen.getByText("Alex's note")).toBeVisible();
  expect(boundary.fetch).toHaveBeenCalledTimes(6);
});
