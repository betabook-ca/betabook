import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import RouterLink from "./router-link";

it("serializes the object destination and honors a cancelled navigation in component tests", () => {
  const onNavigate = vi.fn<(event: { preventDefault: () => void }) => void>((event) =>
    event.preventDefault(),
  );
  render(
    <RouterLink
      href={{ pathname: "/search", query: { q: "two holds", page: 2 }, hash: "results" }}
      onNavigate={onNavigate}
    >
      Find climbs
    </RouterLink>,
  );
  const link = screen.getByRole("link", { name: "Find climbs" });
  expect(link).toHaveAttribute("href", "/search?q=two+holds&page=2#results");
  expect(fireEvent.click(link)).toBe(false);
  expect(onNavigate).toHaveBeenCalledOnce();
});
