import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";

import type { StorySlide } from "@/lib/year-in-review";

import { YearReviewStoryPlayer } from "./story-player";

const SLIDES: StorySlide[] = [
  { kind: "title", year: 2026 },
  { kind: "totals", sends: 12, areas: 3, byDiscipline: [{ type: "boulder", sends: 12 }] },
  { kind: "outro", year: 2026 },
];

const card = () => screen.getByRole("group").getAttribute("aria-label");

it("moves only when the reader asks, by edge arrow or arrow key", async () => {
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" />);
  await user.click(screen.getByRole("button", { name: "Play" }));
  await screen.findByRole("group");
  expect(card()).toBe("Your year in climbing, card 1 of 3");
  expect(screen.getByText("Your 2026 logbook, unpacked.")).toBeInTheDocument();
  // Nothing plays by itself: no pause control, nothing timed to advance.
  expect(screen.queryByRole("button", { name: "Pause" })).not.toBeInTheDocument();
  expect(document.querySelector("[style*='--ms']")).toBeNull();
  expect(screen.queryByRole("button", { name: "Previous card" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next card" }));
  expect(card()).toMatch(/card 2 of 3/);
  await user.click(screen.getByRole("button", { name: "Previous card" }));
  expect(card()).toMatch(/card 1 of 3/);
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(card()).toMatch(/card 3 of 3/);
  await user.keyboard("{ArrowRight}");
  expect(card()).toMatch(/card 3 of 3/);

  // The last card has no forward arrow; its buttons replay or close.
  expect(screen.queryByRole("button", { name: "Next card" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Watch again" }));
  expect(card()).toMatch(/card 1 of 3/);
  await user.keyboard("{ArrowRight}{ArrowRight}");
  await user.click(screen.getByRole("button", { name: "See the full recap" }));
  await waitFor(() => expect(screen.queryByRole("group")).not.toBeInTheDocument());
});

it("plays nothing until Play is pressed, and shows nothing for an empty year", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" />);
  expect(screen.queryByRole("group")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Play" }));
  expect(await screen.findByRole("group")).toHaveAccessibleName(/card 1 of 3/);
  rerender(<YearReviewStoryPlayer slides={[]} year={2026} whose="Your" />);
  expect(screen.queryByRole("button", { name: "Play" })).not.toBeInTheDocument();
});
