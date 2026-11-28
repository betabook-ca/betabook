import { afterEach, expect, it, vi } from "vitest";

import { prepareJournalPhoto } from "./journal-photo-canvas";

/** A canvas that encodes only the types it is given, falling back to PNG for
 * any other as the canvas spec requires. */
function stubBrowser(encodes: string[]) {
  const requested: string[] = [];
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn<() => Promise<{ width: number; height: number; close: () => void }>>(async () => ({
      width: 4032,
      height: 3024,
      close: () => {},
    })),
  );
  const canvas = {
    getContext: () => ({ drawImage: () => {}, imageSmoothingQuality: "low" }),
    convertToBlob: async ({ type }: { type: string }) => {
      requested.push(type);
      return new Blob(["x"], { type: encodes.includes(type) ? type : "image/png" });
    },
  };
  vi.stubGlobal(
    "OffscreenCanvas",
    vi.fn<(width: number, height: number) => typeof canvas>(function OffscreenCanvas() {
      return canvas;
    }),
  );
  return requested;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

it("uploads WebP where the browser encodes it", async () => {
  const requested = stubBrowser(["image/webp", "image/jpeg"]);
  const file = await prepareJournalPhoto(new Blob(["photo"]));
  expect(file.type).toBe("image/webp");
  expect(requested).toEqual(["image/webp"]);
});

it("falls back to JPEG where the browser can't encode WebP, as Safari can't", async () => {
  const requested = stubBrowser(["image/jpeg"]);
  const file = await prepareJournalPhoto(new Blob(["photo"]));
  expect(file.type).toBe("image/jpeg");
  expect(requested).toEqual(["image/webp", "image/jpeg"]);
});
