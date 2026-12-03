"use client";

import { useMounted } from "@/hooks/use-mounted";
import { isMobileDevice } from "@/lib/mobile-detection";

/** Whether sharing opens the native share sheet. Desktop browsers that
 * implement navigator.share still copy the link instead. */
export function useNativeShare(): boolean {
  const mounted = useMounted();
  return mounted && "share" in navigator && isMobileDevice();
}

/** Whether the share sheet takes image files here, not just links. */
export function canShareFiles(): boolean {
  if (typeof navigator.canShare !== "function") return false;
  const probe = new File([new Uint8Array()], "probe.png", { type: "image/png" });
  return navigator.canShare({ files: [probe] });
}

/** Settles quietly when the viewer dismisses the share sheet. */
export async function openShareSheet(data: ShareData): Promise<void> {
  try {
    await navigator.share(data);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) throw error;
  }
}
