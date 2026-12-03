import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type * as Actions from "@/spa/lib/actions-client";

import { YearReviewShareLink } from "./year-review-share-link";

vi.mock("@/spa/lib/actions-client", () => ({
  shareYearReview: vi.fn<typeof Actions.shareYearReview>(),
  unshareYearReview: vi.fn<typeof Actions.unshareYearReview>(),
}));

it("says when every year link stops, and names partners instead of hiding tagged climbers", async () => {
  const user = userEvent.setup();
  render(<YearReviewShareLink year={2026} share={null} shareOrigin="https://example.test" />);
  await user.click(screen.getByRole("button", { name: "Share" }));

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(
    "Whatever you pick, the link stops on March 1, 2027, when your recap moves on to 2027.",
  );
  // The link shows Favourite partner, so the usual note would be wrong.
  expect(dialog).not.toHaveTextContent("Climbers you tagged aren't named.");
  // A private profile shares too: the link shows what its owner sees.
  expect(dialog).not.toHaveTextContent("Sharing is off while your profile is private.");
});
