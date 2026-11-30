import type { Meta, StoryObj } from "@storybook/react-vite";
import { mocked, userEvent, within } from "storybook/test";

import { Markdown } from "@/components/ui/markdown";
import { saveTripNotes } from "@/spa/lib/actions-client";
import { StoryPage } from "@/stories/fixtures/story-layout";
import { TRIP_NOTES, TRIP_REHYPE_PLUGINS } from "@/stories/fixtures/trips";

import { TripNotes } from "./trip-notes";

const notes = TRIP_NOTES.replace("Bring more tape", "<u>Bring more tape</u>");

const meta = {
  title: "Components/Trips/Trip notes",
  component: TripNotes,
  args: {
    tripId: 2,
    notes,
    canEdit: true,
    children: <Markdown rehypePlugins={TRIP_REHYPE_PLUGINS}>{notes}</Markdown>,
  },
  decorators: [
    (Story) => (
      <StoryPage title="Trips">
        <Story />
      </StoryPage>
    ),
  ],
} satisfies Meta<typeof TripNotes>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Reading: Story = {};

export const Empty: Story = { args: { notes: null, children: null } };

/** A friend or share link holder: read-only. */
export const Visitor: Story = { args: { canEdit: false } };

/** The editor is a dialog, which renders outside the canvas. */
async function openEditor(canvasElement: HTMLElement) {
  await userEvent.click(within(canvasElement).getByRole("button", { name: "Edit trip notes" }));
  return within(await within(canvasElement.ownerDocument.body).findByRole("dialog"));
}

export const Editing: Story = {
  play: async ({ canvasElement }) => {
    const editor = await openEditor(canvasElement);
    await editor.findByRole("button", { name: "Bold" });
  },
};

/** A failed save keeps the draft and shows the server's error. */
export const SaveFails: Story = {
  beforeEach: () => {
    mocked(saveTripNotes).mockResolvedValue({
      ok: false,
      error: "Too many changes — try again in a minute",
    });
    return () => mocked(saveTripNotes).mockReset();
  },
  play: async ({ canvasElement }) => {
    const editor = await openEditor(canvasElement);
    await userEvent.click(editor.getByRole("button", { name: "Save notes" }));
    await editor.findByRole("alert");
  },
};
