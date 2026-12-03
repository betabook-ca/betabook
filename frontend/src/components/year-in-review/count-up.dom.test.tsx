import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { CountUp } from "./count-up";

beforeEach(() => {
  // Reduced motion: one of the effect's early returns, which kept the old
  // number on screen.
  vi.stubGlobal(
    "matchMedia",
    vi.fn<(query: string) => Pick<MediaQueryList, "matches">>(() => ({ matches: true })),
  );
});
afterEach(() => vi.unstubAllGlobals());

it("shows a new value at once when it changes", () => {
  const { rerender } = render(<CountUp value={12} />);
  expect(screen.getByText("12")).toBeInTheDocument();
  rerender(<CountUp value={1} />);
  expect(screen.getByText("1")).toBeInTheDocument();
  rerender(<CountUp value={30} />);
  expect(screen.getByText("30")).toBeInTheDocument();
});
