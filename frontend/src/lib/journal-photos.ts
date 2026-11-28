/** The server enforces the same limits (backend/domain/src/journal_photos.rs);
 * these only shape what the form offers. */
export const MAX_JOURNAL_PHOTOS_PER_ENTRY = 4;

/** `PHOTOS_CHANGED_MESSAGE` in backend/db/src/journal_photos.rs: a save
 * listed a photo that no longer exists or isn't the climber's. */
export const PHOTO_GONE_MESSAGE = "A photo is no longer available. Add it again, then save.";

/** The browser shrinks every photo to this before uploading, so phone
 * originals fit under the 3 MB upload limit and leave their GPS and other
 * metadata on the device. The server then stores a 1600 px WebP. */
const UPLOAD_LONG_EDGE = 2048;
export const UPLOAD_QUALITY = 0.9;

export function uploadSize(width: number, height: number) {
  const long = Math.max(width, height);
  if (long <= UPLOAD_LONG_EDGE) return { width, height };
  const scale = UPLOAD_LONG_EDGE / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
