import { UPLOAD_QUALITY, uploadSize } from "@/lib/journal-photos";

/** Kept apart so the picker can be tested in jsdom, which has neither
 * `OffscreenCanvas` nor `createImageBitmap`, by passing a stand-in. */
export type PrepareJournalPhoto = (source: Blob) => Promise<File>;

export class UnreadablePhotoError extends Error {}

export const prepareJournalPhoto: PrepareJournalPhoto = async (source) => {
  let bitmap: ImageBitmap;
  try {
    // `from-image` applies EXIF orientation, so a photo taken sideways on a
    // phone is stored upright and needs no metadata to display.
    bitmap = await createImageBitmap(source, { imageOrientation: "from-image" });
  } catch {
    throw new UnreadablePhotoError("That file doesn't look like a photo we can read.");
  }
  try {
    const size = uploadSize(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(size.width, size.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D context unavailable");
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    // Safari can't encode WebP and returns a PNG instead, several times the
    // size; JPEG keeps its uploads under the limit. The server stores WebP.
    const webp = await canvas.convertToBlob({ type: "image/webp", quality: UPLOAD_QUALITY });
    if (webp.type === "image/webp")
      return new File([webp], "journal-photo.webp", { type: webp.type });
    const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: UPLOAD_QUALITY });
    return new File([jpeg], "journal-photo.jpg", { type: jpeg.type });
  } finally {
    bitmap.close();
  }
};
