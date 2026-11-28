import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

import { markNotificationsRead } from "@/spa/lib/actions-client";
import { fetchJson } from "@/spa/lib/fetch-json";
import FeedRoute from "@/spa/routes/feed-route";

const alerts = vi.hoisted(() => ({
  userId: "owner",
  count: 2 as number | null,
  refresh: vi.fn<() => Promise<void>>(async () => {}),
}));

vi.mock("@/spa/lib/fetch-json", () => ({ fetchJson: vi.fn<typeof fetchJson>() }));
vi.mock("@/spa/lib/actions-client", () => ({
  markNotificationsRead: vi.fn<typeof markNotificationsRead>(async () => ({
    ok: true,
    value: undefined,
  })),
}));
vi.mock("@/components/feed/send-alerts-provider", () => ({ useSendAlerts: () => alerts }));
vi.mock("@/hooks/use-client-session", () => ({
  useClientSession: () => ({ user: { id: "owner" } }),
}));

beforeEach(() => {
  vi.mocked(markNotificationsRead).mockClear();
  alerts.refresh.mockClear();
  vi.mocked(fetchJson).mockReset();
  vi.mocked(fetchJson).mockResolvedValue({
    view: "all",
    page: { days: [], hasMore: false },
    hasFriends: true,
  });
});

function renderFeed() {
  render(
    <MemoryRouter initialEntries={["/feed"]}>
      <FeedRoute viewerId="owner" />
    </MemoryRouter>,
  );
}

it("dismisses unread send alerts once the feed loads", async () => {
  alerts.count = 2;
  renderFeed();
  await waitFor(() => expect(alerts.refresh).toHaveBeenCalledOnce());
  expect(markNotificationsRead).toHaveBeenCalledOnce();
});

it("writes nothing when no alert is unread", async () => {
  alerts.count = 0;
  renderFeed();
  await screen.findByText("No activity to show yet.");
  expect(markNotificationsRead).not.toHaveBeenCalled();
});
