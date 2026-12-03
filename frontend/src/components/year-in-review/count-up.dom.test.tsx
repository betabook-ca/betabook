import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CountUp } from "./count-up";

afterEach(() => vi.unstubAllGlobals());

/** Reduced motion as a setting the test can change mid-page. */
function reducedMotion(initially: boolean) {
  const query = { matches: initially };
  vi.stubGlobal(
    "matchMedia",
    vi.fn<(media: string) => Pick<MediaQueryList, "matches">>(() => query),
  );
  return query;
}

it("shows a new value at once when it changes", () => {
  // Reduced motion: one of the effect's early returns, which kept the old
  // number on screen.
  reducedMotion(true);
  const { rerender } = render(<CountUp value={12} />);
  expect(screen.getByText("12")).toBeInTheDocument();
  rerender(<CountUp value={1} />);
  expect(screen.getByText("1")).toBeInTheDocument();
  rerender(<CountUp value={30} />);
  expect(screen.getByText("30")).toBeInTheDocument();
});

it("stays still when reduced motion is turned on before the number scrolls into view", () => {
  const setting = reducedMotion(false);
  type Reveal = (entries: Pick<IntersectionObserverEntry, "isIntersecting">[]) => void;
  let reveal: Reveal | undefined;
  vi.stubGlobal(
    "IntersectionObserver",
    vi.fn<(callback: Reveal) => Pick<IntersectionObserver, "observe" | "disconnect">>(
      function observer(callback) {
        reveal = callback;
        return { observe: vi.fn<() => void>(), disconnect: vi.fn<() => void>() };
      },
    ),
  );
  // jsdom lays nothing out, so the number starts off screen and waits.
  render(<CountUp value={40} />);

  setting.matches = true;
  act(() => reveal?.([{ isIntersecting: true }]));
  expect(screen.getByText("40")).toBeInTheDocument();
});
