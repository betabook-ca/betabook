import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { ActionResult } from "@/lib/action-result";
import { saveTripNotes } from "@/spa/lib/actions-client";
import { watchOverlayKinds } from "@/tests/vitest/overlay-kinds";
import { stubViewport } from "@/tests/vitest/viewport";

import { TripNotes } from "./trip-notes";

vi.mock("@/spa/lib/actions-client", () => ({
  saveTripNotes: vi.fn<() => Promise<ActionResult>>(),
}));

const refresh = vi.fn<() => void>();
vi.mock("@/spa/lib/navigation", () => ({ useRouter: () => ({ refresh }) }));

const TRIP = 7;
const STORED = "# Day one\n\n**Sent** the project.";

function Example({ notes = STORED, canEdit = true }: { notes?: string | null; canEdit?: boolean }) {
  return (
    <TripNotes tripId={TRIP} notes={notes} canEdit={canEdit}>
      {notes && <p>Rendered on the server.</p>}
    </TripNotes>
  );
}

const editor = () => screen.getByRole("dialog", { name: "Edit trip notes" });
const field = () => within(editor()).findByRole("textbox", { name: /trip notes/i });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

// ProseMirror measures the caret when typing, which jsdom does not lay out.
beforeAll(() => {
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [],
  });
  Object.defineProperty(Range.prototype, "getBoundingClientRect", {
    configurable: true,
    value: () => new DOMRect(),
  });
});
afterAll(() => {
  Reflect.deleteProperty(Range.prototype, "getClientRects");
  Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
});
afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
  vi.mocked(saveTripNotes).mockReset();
  vi.mocked(saveTripNotes).mockResolvedValue({ ok: true, value: undefined });
  refresh.mockReset();
});

it("renders the notes and opens the editor with formatted notes", async () => {
  const user = userEvent.setup();
  render(<Example />);

  expect(screen.getByText("Rendered on the server.")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));

  expect(within(await field()).getByRole("heading", { name: "Day one" })).toBeInTheDocument();
  expect(within(await field()).getByText("Sent").tagName).toBe("STRONG");
  expect(screen.getByText("Rendered on the server.")).toBeInTheDocument();
});

it("has a visible heading", () => {
  render(<Example />);

  expect(screen.getByRole("heading", { name: "Trip notes" })).not.toHaveClass("sr-only");
});

it("puts the edit button inside the notes card", () => {
  render(<Example />);

  const notes = screen.getByText("Rendered on the server.");
  const edit = screen.getByRole("button", { name: "Edit trip notes" });
  const card = edit.parentElement;

  // The button comes before the notes in the card, so the text wraps around it.
  expect(card).toContainElement(notes);
  expect(card).not.toBe(screen.getByRole("region", { name: "Trip notes" }));
  expect(card?.firstElementChild).toBe(edit);
  // A pencil icon, like the edit button for climb and area descriptions.
  expect(edit.textContent).toBe("");
});

it("moves focus into the editor and back to the button on close", async () => {
  const user = userEvent.setup();
  render(<Example />);

  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));
  await waitFor(() => expect(editor()).toContainElement(document.activeElement as HTMLElement));

  await user.click(within(editor()).getByRole("button", { name: "Cancel" }));
  await closed();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Edit trip notes" })).toHaveFocus(),
  );
});

it("shows notes read-only to non-owners", () => {
  const { rerender } = render(<Example canEdit={false} />);

  expect(screen.getByText("Rendered on the server.")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();

  rerender(<Example notes={null} canEdit={false} />);
  expect(screen.getByText("No trip notes yet.")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("offers to write notes when a trip has none", async () => {
  const user = userEvent.setup();
  render(<Example notes={null} />);

  // The empty state doesn't assume the trip is over.
  expect(screen.getByText("No trip notes yet.")).toBeInTheDocument();
  expect(screen.queryByText(/how it went/i)).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Write trip notes" }));
  expect(await field()).toHaveAttribute("contenteditable", "true");
});

it("labels the field with no extra hint", async () => {
  const user = userEvent.setup();
  render(<Example />);

  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));

  expect(await field()).toBeInTheDocument();
  expect(within(editor()).queryByRole("button", { name: /^About/ })).not.toBeInTheDocument();
  expect(editor()).not.toHaveTextContent(/friends can read/i);
});

it("saves visual formatting as Markdown and closes the editor", async () => {
  const user = userEvent.setup();
  render(<Example notes={null} />);

  await user.click(screen.getByRole("button", { name: "Write trip notes" }));
  const textbox = await field();
  await user.click(within(editor()).getByRole("button", { name: "Heading" }));
  await waitFor(() => expect(textbox).toHaveFocus());
  await user.keyboard("Camped at the Pit.");
  await user.click(within(editor()).getByRole("button", { name: "Save notes" }));

  await waitFor(() =>
    expect(saveTripNotes).toHaveBeenCalledExactlyOnceWith(TRIP, "## Camped at the Pit."),
  );
  await closed();
  expect(refresh).not.toHaveBeenCalled();
});

it("keeps the draft and shows the error when saving fails", async () => {
  vi.mocked(saveTripNotes).mockResolvedValue({ ok: false, error: "Those notes are too long." });
  const user = userEvent.setup();
  render(<Example />);

  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));
  const textbox = await field();
  textbox.focus();
  const selection = window.getSelection();
  selection?.selectAllChildren(textbox.querySelector("p")!);
  selection?.collapseToEnd();
  await user.keyboard(" More.");
  await user.click(within(editor()).getByRole("button", { name: "Save notes" }));

  expect(await within(editor()).findByRole("alert")).toHaveTextContent("Those notes are too long.");
  expect(await field()).toHaveTextContent("the project. More.");
  expect(refresh).not.toHaveBeenCalled();
});

it("does not save twice while a save is in progress", async () => {
  let finish: (result: ActionResult) => void = () => {};
  vi.mocked(saveTripNotes).mockReturnValue(
    new Promise<ActionResult>((resolve) => {
      finish = resolve;
    }),
  );
  const user = userEvent.setup();
  render(<Example />);

  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));
  const save = within(editor()).getByRole("button", { name: "Save notes" });
  await user.click(save);
  await waitFor(() => expect(save).toBeDisabled());
  await user.click(save);

  finish({ ok: true, value: undefined });
  await closed();
  expect(saveTripNotes).toHaveBeenCalledOnce();
});

it("discards the draft on cancel", async () => {
  const user = userEvent.setup();
  render(<Example />);

  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));
  (await field()).focus();
  await user.keyboard(" Never mind.");
  await user.click(within(editor()).getByRole("button", { name: "Cancel" }));
  await closed();

  expect(saveTripNotes).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));
  expect(within(await field()).getByText("Sent")).toBeInTheDocument();
  expect(await field()).not.toHaveTextContent("Never mind.");
});

it("preserves source that the visual editor cannot round-trip", async () => {
  const user = userEvent.setup();
  const source = "![Topo](https://example.com/topo.jpg)";
  render(<Example notes={source} />);

  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));
  expect(await field()).toHaveValue(source);
  await user.click(within(editor()).getByRole("button", { name: "Save notes" }));
  await waitFor(() => expect(saveTripNotes).toHaveBeenCalledExactlyOnceWith(TRIP, source));
});

it("opens as a modal on desktop", async () => {
  stubViewport("desktop");
  const user = userEvent.setup();
  render(<Example />);
  const overlays = watchOverlayKinds();

  await user.click(screen.getByRole("button", { name: "Edit trip notes" }));
  expect(editor()).toBeInTheDocument();
  expect(overlays.seen).toEqual(["modal"]);
  overlays.stop();
});
