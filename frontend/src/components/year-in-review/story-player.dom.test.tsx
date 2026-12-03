import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { StorySlide } from "@/lib/year-in-review";

import { SLIDE_MS, StoryStage, YearReviewStoryPlayer } from "./story-player";

const SLIDES: StorySlide[] = [
  { kind: "title", year: 2026 },
  { kind: "totals", sends: 12, areas: 3, byDiscipline: [{ type: "boulder", sends: 12 }] },
  { kind: "outro", year: 2026 },
];

const card = () => screen.getByRole("group").getAttribute("aria-label");

it("steps through the cards by button, key and the end of each card's time", async () => {
  const user = userEvent.setup();
  const close = vi.fn<() => void>();
  render(<StoryStage slides={SLIDES} whose="Your" onClose={close} />);
  expect(card()).toBe("Your year in climbing, card 1 of 3");
  expect(screen.getByText("Your 2026 logbook, unpacked.")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(card()).toMatch(/card 2 of 3/);
  await user.click(screen.getByRole("button", { name: "Back" }));
  expect(card()).toMatch(/card 1 of 3/);
  await user.keyboard("{ArrowRight}");
  expect(card()).toMatch(/card 2 of 3/);

  // A card moves on when its progress segment finishes filling.
  const segment = document.querySelector("[style*='--ms']");
  expect(segment?.getAttribute("style")).toContain(`${SLIDE_MS}ms`);
  // jsdom has no CSS animation, so React listens for the WebKit-prefixed name.
  if (segment) fireEvent(segment, new Event("webkitAnimationEnd", { bubbles: true }));
  expect(card()).toMatch(/card 3 of 3/);

  // The last card waits for the reader: no Next, and its buttons replay or close.
  expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Watch again" }));
  expect(card()).toMatch(/card 1 of 3/);
  await user.keyboard("{ArrowRight}{ArrowRight}");
  await user.click(screen.getByRole("button", { name: "See the full recap" }));
  expect(close).toHaveBeenCalledOnce();
});

it("pauses and resumes from its button", async () => {
  const user = userEvent.setup();
  render(<StoryStage slides={SLIDES} whose="Ada's" onClose={() => {}} />);
  await user.click(screen.getByRole("button", { name: "Pause" }));
  expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  await user.keyboard(" ");
  expect(screen.getByRole("button", { name: "Pause" })).toBeInTheDocument();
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
