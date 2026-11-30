"use client";

import { Button, type UseOverlayStateReturn } from "@heroui/react";
import { useState } from "react";

import { AreaPicker, type PickedArea } from "@/components/areas/area-picker";
import { useReviewRequest } from "@/components/climbs/review-request";
import { InlineAlert } from "@/components/ui/inline-alert";
import { DialogActions, ResponsiveDialog } from "@/components/ui/responsive-dialog";
import type { ActionResult } from "@/lib/action-result";
import type { GatedActionResult } from "@/spa/lib/action-contracts";

/** Picking where a climb or area moves to. A plain dialog, not an
 * alertdialog: this is a tree search, not an interruption. */
export function AreaMoveDialog({
  state,
  title,
  pendingMessage,
  onMove,
}: {
  state: UseOverlayStateReturn;
  title: string;
  pendingMessage: string;
  onMove: (areaId: number) => Promise<ActionResult<GatedActionResult>>;
}) {
  const [picked, setPicked] = useState<PickedArea | null>(null);
  const { close } = state;
  const {
    pending,
    error,
    notice,
    submit,
    reset: resetReview,
  } = useReviewRequest({
    queuedNotice: pendingMessage,
    onApplied: close,
  });

  function reset() {
    setPicked(null);
    resetReview();
  }

  function move() {
    if (picked && !pending) submit(() => onMove(picked.id));
  }

  return (
    <ResponsiveDialog
      state={state}
      title={notice ? "Submitted for review" : title}
      size="lg"
      isPending={pending}
      onClose={reset}
      footer={
        <DialogActions>
          {notice ? (
            // "Done" rather than "Close", because the dialog's own close
            // button already uses that label.
            <Button variant="ghost" onPress={close}>
              Done
            </Button>
          ) : (
            <>
              <Button variant="ghost" onPress={close} isDisabled={pending}>
                Cancel
              </Button>
              <Button onPress={move} isDisabled={pending || !picked}>
                Move
              </Button>
            </>
          )}
        </DialogActions>
      }
    >
      {notice ? (
        <InlineAlert status="success">{notice}</InlineAlert>
      ) : (
        <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
          <AreaPicker
            selected={picked}
            onSelectedChange={(area) => {
              if (!pending) setPicked(area);
            }}
          />
          {error && <InlineAlert>{error}</InlineAlert>}
        </fieldset>
      )}
    </ResponsiveDialog>
  );
}
