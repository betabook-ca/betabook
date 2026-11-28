"use client";

import { Button, useOverlayState } from "@heroui/react";
import { Pencil } from "lucide-react";
import { lazy, Suspense, useState, useTransition, type ReactNode } from "react";

import { cardClass } from "@/components/ui/card";
import { InlineAlert } from "@/components/ui/inline-alert";
import { DialogActions, ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionHeading } from "@/components/ui/typography";
import { MAX_TRIP_NOTES } from "@/lib/trips";
import { saveTripNotes } from "@/spa/lib/actions-client";

const TripNotesEditor = lazy(() => import("./trip-notes-editor"));

/** Same line length as the journal, at the notes' text size. */
const MEASURE_CLASS = "max-w-[65ch] text-sm";

export function TripNotes({
  tripId,
  notes,
  canEdit,
  children,
}: {
  /** Needed only to save, so only an editor is given it: a client
   * component's props reach the page, and a trip link's readers aren't given
   * the trip id. */
  tripId?: number;
  /** Markdown source, used to fill the editor. */
  notes: string | null;
  canEdit: boolean;
  /** The notes rendered on the server. */
  children: ReactNode;
}) {
  const editor = useOverlayState();
  const [draft, setDraft] = useState("");
  const [initial, setInitial] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function startEditing() {
    setDraft(notes ?? "");
    setInitial(notes ?? "");
    setError(null);
    editor.open();
  }

  function handleSave() {
    if (pending || draft.length > MAX_TRIP_NOTES || tripId === undefined) return;
    setError(null);
    startTransition(async () => {
      const result = await saveTripNotes(tripId, draft);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      editor.close();
    });
  }

  return (
    <section aria-label="Trip notes" className="flex min-w-0 flex-col gap-3">
      <SectionHeading>Trip notes</SectionHeading>
      {notes ? (
        <div className={`flow-root ${cardClass("fluid", "bordered")}`}>
          {canEdit && (
            <Button
              isIconOnly
              variant="ghost"
              size="sm"
              aria-label="Edit trip notes"
              onPress={startEditing}
              // Floated to the card's top-right corner, so the notes wrap
              // around it instead of starting below it.
              className="float-right -mt-2 -mr-2 mb-1 ml-2 sm:-mt-3 sm:-mr-3"
            >
              <Pencil className="size-4" />
            </Button>
          )}
          <div className={MEASURE_CLASS}>{children}</div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-separator py-2">
          <p className="text-sm text-muted">No trip notes yet.</p>
          {canEdit && (
            <Button variant="outline" size="sm" onPress={startEditing}>
              <Pencil className="size-4" />
              Write trip notes
            </Button>
          )}
        </div>
      )}

      {canEdit && (
        <ResponsiveDialog
          state={editor}
          title="Edit trip notes"
          size="lg"
          presentation="fullscreen"
          mobileActionHeaderTitle="Trip notes"
          isPending={pending}
          footer={
            <DialogActions>
              <Button variant="ghost" isDisabled={pending} onPress={editor.close}>
                Cancel
              </Button>
              <Button
                aria-label="Save notes"
                isDisabled={pending || draft.length > MAX_TRIP_NOTES}
                onPress={handleSave}
              >
                <span>
                  Save<span className="max-md:hidden"> notes</span>
                </span>
              </Button>
            </DialogActions>
          }
        >
          <div className="flex flex-col gap-3 max-md:h-full max-md:min-h-0">
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <TripNotesEditor
                initial={initial}
                draft={draft}
                onChange={setDraft}
                pending={pending}
              />
            </Suspense>
            {error && <InlineAlert>{error}</InlineAlert>}
          </div>
        </ResponsiveDialog>
      )}
    </section>
  );
}
