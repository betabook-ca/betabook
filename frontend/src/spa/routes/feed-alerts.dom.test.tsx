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
const router = vi.hoisted(() => ({
  refresh: vi.fn<() => void>(),
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
}));

vi.mock("@/spa/lib/fetch-json", () => ({ fetchJson: vi.fn<typeof fetchJson>() }));
vi.mock("@/spa/lib/actions-client", () => ({
  markNotificationsRead: vi.fn<typeof markNotificationsRead>(async () => ({
    ok: true,
    value: undefined,
  })),
}));
vi.mock("@/spa/lib/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/spa/lib/navigation")>()),
  useRouter: () => router,
}));
vi.mock("@/components/feed/send-alerts-provider", () => ({ useSendAlerts: () => alerts }));
vi.mock("@/hooks/use-client-session", () => ({
  useClientSession: () => ({ user: { id: "owner" } }),
}));

beforeEach(() => {
  vi.mocked(markNotificationsRead).mockClear();
  alerts.refresh.mockClear();
  router.refresh.mockClear();
  vi.mocked(fetchJson).mockReset();
  vi.mocked(fetchJson).mockResolvedValue({
    view: "all",
    page: { days: [], hasMore: false },
    hasFriends: true,
  });
});

const feed = () => (
  <MemoryRouter initialEntries={["/feed"]}>
    <FeedRoute viewerId="owner" />
  </MemoryRouter>
);

it("dismisses unread send alerts once the feed loads", async () => {
  alerts.count = 2;
  render(feed());
  await waitFor(() => expect(alerts.refresh).toHaveBeenCalledOnce());
  expect(markNotificationsRead).toHaveBeenCalledOnce();
});

it("writes nothing when no alert is unread", async () => {
  alerts.count = 0;
  render(feed());
  await screen.findByText("No activity to show yet.");
  expect(markNotificationsRead).not.toHaveBeenCalled();
});

it("reloads instead of dismissing an alert that arrives after the feed loaded", async () => {
  alerts.count = 0;
  const { rerender } = render(feed());
  await screen.findByText("No activity to show yet.");

  alerts.count = 1;
  rerender(feed());

  await waitFor(() => expect(router.refresh).toHaveBeenCalledOnce());
  expect(markNotificationsRead).not.toHaveBeenCalled();
});
