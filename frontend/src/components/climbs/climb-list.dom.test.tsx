import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import type { ClimbWithAreaName } from "@/lib/catalog-types";

import { ClimbList } from "./climb-list";

const climbs: ClimbWithAreaName[] = [
  { id: 1, name: "Arete", type: "sport", grade: 20, areaId: 1, areaName: "Cedar", brokenOn: null },
  { id: 2, name: "Slab", type: "boulder", grade: 3, areaId: 1, areaName: "Cedar", brokenOn: null },
];

it("renders the climbs as a list of items, one link per row", () => {
  render(<ClimbList climbs={climbs} />);
  const list = screen.getByRole("list");
  const rows = within(list).getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  expect(within(rows[0]).getByRole("link", { name: "Arete" })).toBeInTheDocument();
  expect(within(rows[1]).getByRole("link", { name: "Slab" })).toBeInTheDocument();
});

it("ends an unrated climb's grade line at the grade, as a send row does", () => {
  render(
    <ClimbList
      climbs={climbs}
      sendStats={{
        1: { avgRating: 4.5, sendCount: 12, avgSuggestedGrade: null },
        2: { avgRating: null, sendCount: 0, avgSuggestedGrade: null },
      }}
    />,
  );
  const [rated, unrated] = within(screen.getByRole("list")).getAllByRole("listitem");
  expect(within(rated).getByText("4.5")).toBeInTheDocument();
  // One "·" after the grade, one between the discipline and the area.
  expect(within(rated).getAllByText("·")).toHaveLength(2);
  expect(within(unrated).getByText("0 ascents")).toBeInTheDocument();
  expect(within(unrated).queryByText("—")).not.toBeInTheDocument();
  expect(within(unrated).getAllByText("·")).toHaveLength(1);
});
