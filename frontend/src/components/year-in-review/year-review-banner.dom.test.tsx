import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import type * as Actions from "@/spa/lib/actions-client";
import { dismissFeatureAnnouncement } from "@/spa/lib/actions-client";

import { YearReviewBanner } from "./year-review-banner";
import { useYearReviewStatus, type YearReviewStatus } from "./year-review-status";

vi.mock("@/spa/lib/actions-client", () => ({
  dismissFeatureAnnouncement: vi
    .fn<typeof Actions.dismissFeatureAnnouncement>()
    .mockResolvedValue({ ok: true, value: undefined }),
}));
vi.mock("./year-review-status", () => ({
  useYearReviewStatus: vi.fn<() => YearReviewStatus | null>(),
}));

const statusFor = (userId: string): YearReviewStatus => ({
  userId,
  year: 2026,
  featureId: "year-in-review-2026",
  active: true,
  daysOut: 12,
  sends: 30,
  dismissed: false,
});

it("keeps one account's dismissal from hiding the next account's banner", async () => {
  const user = userEvent.setup();
  vi.mocked(useYearReviewStatus).mockReturnValue(statusFor("first"));
  const { rerender } = render(
    <MemoryRouter initialEntries={["/journal"]}>
      <YearReviewBanner />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByText("Your 2026 in climbing is ready.")).not.toBeInTheDocument();
  expect(dismissFeatureAnnouncement).toHaveBeenCalledWith("year-in-review-2026");

  // Another account signs in on the same tab, without a reload.
  vi.mocked(useYearReviewStatus).mockReturnValue(statusFor("second"));
  rerender(
    <MemoryRouter initialEntries={["/journal"]}>
      <YearReviewBanner />
    </MemoryRouter>,
  );
  expect(screen.getByText("Your 2026 in climbing is ready.")).toBeInTheDocument();
});
