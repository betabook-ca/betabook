import { useOverlayState } from "@heroui/react";
import { useState, useTransition } from "react";

import { GENERIC_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";

export function useDeleteConfirmation(
  remove: () => Promise<ActionResult<unknown>>,
  {
    captureView,
    onDeleted,
    fallback = GENERIC_ERROR_MESSAGE,
  }: {
    captureView?: () => () => boolean;
    onDeleted?: () => void;
    fallback?: string;
  } = {},
) {
  const state = useOverlayState();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  function open() {
    setError(null);
    state.open();
  }
  function onConfirm() {
    const isCurrent = captureView?.();
    setError(null);
    startTransition(async () => {
      try {
        const result = await remove();
        if (isCurrent && !isCurrent()) return;
        if (!result.ok) {
          setError(result.error);
          return;
        }
        state.close();
        onDeleted?.();
      } catch {
        if (!isCurrent || isCurrent()) setError(fallback);
      }
    });
  }
  return { open, dialog: { state, error, isPending, onConfirm } };
}
