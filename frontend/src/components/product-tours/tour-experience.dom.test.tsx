import { render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import { PRODUCT_TOURS } from "@/lib/product-tour";

import { TourExperience } from "./tour-experience";

vi.mock("@/components/product-tours/registry", () => ({
  PRODUCT_TOUR_LOADERS: { journal: async () => () => null },
}));
vi.mock("@/components/product-tours/tour-overlay", () => ({ TourOverlay: () => null }));

it("measures the frame that mounts after redirecting an already seen step", async () => {
  const { container } = render(
    <MemoryRouter initialEntries={["/tutorial/journal/journal-filters?mode=updates"]}>
      <TourExperience userId="member" tour={PRODUCT_TOURS[0]} savedVersion={1}>
        {null}
      </TourExperience>
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(container.firstElementChild).toHaveStyle({ height: `${window.innerHeight - 16}px` }),
  );
});
