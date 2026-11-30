import { useOverlayState } from "@heroui/react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { ActionResult } from "@/lib/action-result";
import { createArea } from "@/spa/lib/actions-client";
import { deferredResult } from "@/tests/vitest/deferred-result";
import { stubViewport } from "@/tests/vitest/viewport";

import { AreaFormDrawer } from "./area-form-drawer";

vi.mock("@/spa/lib/actions-client", () => ({
  createArea: vi.fn<typeof createArea>(),
  updateArea: vi.fn<() => Promise<ActionResult>>(),
}));
vi.mock("@/spa/lib/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn<() => void>(), push: vi.fn<(href: string) => void>() }),
}));

function AreaDrawer() {
  const state = useOverlayState({ defaultOpen: true });
  return <AreaFormDrawer parentId={1} state={state} />;
}

it("keeps the add-area dialog open while the save is in flight", async () => {
  stubViewport("mobile");
  const save = deferredResult();
  vi.mocked(createArea).mockReturnValue(save.promise);
  const user = userEvent.setup();
  render(<AreaDrawer />);

  const dialog = await screen.findByRole("dialog", { name: "Add area" });
  await user.type(screen.getByRole("textbox", { name: "Name" }), "North Woods");
  await user.click(screen.getByRole("button", { name: "Add area" }));
  // The disabled submit drops focus to the body, so Escape goes to the dialog.
  vi.useFakeTimers();
  try {
    fireEvent.keyDown(dialog, { key: "Escape" });
    await act(() => vi.advanceTimersByTimeAsync(400));
  } finally {
    vi.useRealTimers();
  }
  expect(dialog).toBeInTheDocument();

  save.finish(7);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});
