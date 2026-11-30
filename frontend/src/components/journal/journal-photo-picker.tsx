"use client";

import { Button } from "@heroui/react";
import { Camera, RotateCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { GENERIC_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import {
  prepareJournalPhoto,
  UnreadablePhotoError,
  type PrepareJournalPhoto,
} from "@/lib/journal-photo-canvas";
import { MAX_JOURNAL_PHOTOS_PER_ENTRY, PHOTO_GONE_MESSAGE } from "@/lib/journal-photos";
import type { JournalPhoto, UploadedJournalPhoto } from "@/lib/logbook-types";
import { uploadJournalPhoto } from "@/spa/lib/actions-client";

export type UploadJournalPhoto = (
  file: File,
  signal: AbortSignal,
) => Promise<ActionResult<UploadedJournalPhoto>>;

const defaultUpload: UploadJournalPhoto = (file, signal) => {
  const data = new FormData();
  data.set("photo", file);
  return uploadJournalPhoto(data, signal);
};

const MAX_PARALLEL_UPLOADS = 2;

type UploadSlots = { active: number; waiting: (() => void)[] };

/** Outside the hook: the React Compiler can't compile `try`/`finally`. */
async function withUploadSlot<T>(pool: UploadSlots, run: () => Promise<T>): Promise<T> {
  if (pool.active >= MAX_PARALLEL_UPLOADS) {
    await new Promise<void>((resolve) => pool.waiting.push(resolve));
  }
  pool.active += 1;
  try {
    return await run();
  } finally {
    pool.active -= 1;
    pool.waiting.shift()?.();
  }
}

type PickedPhoto = {
  key: string;
  /** A local preview, so nothing waits on the network to show the photo. */
  preview: string;
  status: "working" | "done" | "failed";
  photo?: Pick<JournalPhoto, "id" | "url" | "width" | "height">;
  source?: File;
  error?: string;
};

export function useJournalPhotoUploads({
  initial = [],
  prepare = prepareJournalPhoto,
  upload = defaultUpload,
}: {
  initial?: readonly JournalPhoto[];
  prepare?: PrepareJournalPhoto;
  upload?: UploadJournalPhoto;
} = {}) {
  const [items, setItemsState] = useState<PickedPhoto[]>(() =>
    initial.map((photo) => ({
      key: `saved-${photo.id}`,
      preview: photo.url,
      status: "done",
      photo,
    })),
  );
  // Mirrors of state for a save that awaits uploads: it reads what they ended
  // as, not what the form showed when Save was pressed.
  const latest = useRef({ items, changed: false });
  const inFlight = useRef(new Map<string, { controller: AbortController; done: Promise<void> }>());
  const [changed, setChangedState] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploadsLeft, setUploadsLeft] = useState<number | null>(null);
  const nextKey = useRef(0);
  // Decoding a 12-megapixel photo takes about 48 MB, so photos are prepared
  // one at a time; mobile Safari reloads a tab that uses too much memory.
  const preparing = useRef<Promise<unknown>>(Promise.resolve());
  const slots = useRef<UploadSlots>({ active: 0, waiting: [] });
  const previews = useRef(new Set<string>());

  useEffect(() => {
    const owned = previews.current;
    const uploads = inFlight.current;
    return () => {
      for (const { controller } of uploads.values()) controller.abort();
      for (const url of owned) URL.revokeObjectURL(url);
    };
  }, []);

  function setItems(next: (current: PickedPhoto[]) => PickedPhoto[]) {
    latest.current.items = next(latest.current.items);
    setItemsState(latest.current.items);
  }

  function markChanged() {
    latest.current.changed = true;
    setChangedState(true);
  }

  function update(key: string, change: Partial<PickedPhoto>) {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...change } : item)),
    );
  }

  async function prepareAndUpload(key: string, source: File, signal: AbortSignal) {
    update(key, { status: "working", error: undefined });
    let prepared: File;
    try {
      const turn = preparing.current.then(() => {
        signal.throwIfAborted();
        return prepare(source);
      });
      preparing.current = turn.catch(() => undefined);
      prepared = await turn;
    } catch (cause) {
      if (signal.aborted) return;
      update(key, {
        status: "failed",
        error: cause instanceof UnreadablePhotoError ? cause.message : GENERIC_ERROR_MESSAGE,
      });
      return;
    }
    // One silent retry covers a dropped connection; a refusal the server
    // explains, such as a spent monthly allowance, would only repeat.
    const uploadPrepared = () => {
      signal.throwIfAborted();
      return upload(prepared, signal);
    };
    if (signal.aborted) return;
    let result = await withUploadSlot(slots.current, uploadPrepared).catch(() => null);
    if (signal.aborted) return;
    if (!result || (!result.ok && result.error === GENERIC_ERROR_MESSAGE)) {
      result = await withUploadSlot(slots.current, uploadPrepared).catch(() => null);
      if (signal.aborted) return;
    }
    if (!result || !result.ok) {
      update(key, { status: "failed", error: result?.error ?? GENERIC_ERROR_MESSAGE });
      return;
    }
    const { id, url, width, height } = result.value;
    update(key, { status: "done", photo: { id, url, width, height } });
    if (result.value.uploadsLeft != null) setUploadsLeft(result.value.uploadsLeft);
  }

  function send(key: string, source: File) {
    if (inFlight.current.has(key)) return;
    const controller = new AbortController();
    // Save may already be waiting while an image is decoding. Removing the
    // photo releases that wait even when the decoder cannot be interrupted.
    const removed = new Promise<void>((resolve) => {
      controller.signal.addEventListener("abort", () => resolve(), { once: true });
    });
    const task = prepareAndUpload(key, source, controller.signal);
    const done = Promise.race([task, removed]).finally(() => inFlight.current.delete(key));
    inFlight.current.set(key, { controller, done });
  }

  function add(files: readonly File[]) {
    const room = MAX_JOURNAL_PHOTOS_PER_ENTRY - latest.current.items.length;
    const taken = files.slice(0, Math.max(0, room));
    setNotice(
      files.length > taken.length
        ? `Added ${taken.length} ${taken.length === 1 ? "photo" : "photos"} — that's the limit for one entry`
        : null,
    );
    if (taken.length === 0) return;
    const added = taken.map((source) => {
      const preview = URL.createObjectURL(source);
      previews.current.add(preview);
      nextKey.current += 1;
      return { key: `new-${nextKey.current}`, preview, status: "working" as const, source };
    });
    setItems((current) => [...current, ...added]);
    markChanged();
    for (const item of added) send(item.key, item.source);
  }

  function remove(key: string) {
    inFlight.current.get(key)?.controller.abort();
    const removed = latest.current.items.find((item) => item.key === key);
    if (removed && previews.current.delete(removed.preview)) URL.revokeObjectURL(removed.preview);
    setItems((current) => current.filter((item) => item.key !== key));
    markChanged();
    setNotice(null);
  }

  function retry(key: string) {
    const item = latest.current.items.find((candidate) => candidate.key === key);
    if (item?.source) send(key, item.source);
  }

  /** Uploads that never reached a saved entry are deleted after a week.
   * Photos already saved on the entry have no source and stay as they are. */
  function reuploadUnsaved() {
    for (const item of latest.current.items) {
      if (item.status === "done" && item.source) send(item.key, item.source);
    }
  }

  async function settleForSave(): Promise<
    { ok: true; changed: boolean; ids: number[] } | { ok: false; error: string }
  > {
    while (inFlight.current.size > 0) {
      await Promise.allSettled(Array.from(inFlight.current.values(), (upload) => upload.done));
    }
    const settled = latest.current.items;
    const failed = settled.filter((item) => item.status !== "done").length;
    if (failed > 0) return { ok: false, error: failedPhotosMessage(failed) };
    return { ok: true, changed: latest.current.changed, ids: doneIds(settled) };
  }

  return {
    items,
    add,
    remove,
    retry,
    notice,
    uploadsLeft,
    settleForSave,
    recoverFromSave(error: string) {
      if (error !== PHOTO_GONE_MESSAGE) return error;
      reuploadUnsaved();
      return "A photo had expired and is uploading again. Save once it finishes.";
    },
    /** True once the form's photos differ from the entry's saved ones. */
    changed,
    uploading: items.filter((item) => item.status === "working").length,
  };
}

function doneIds(items: readonly PickedPhoto[]) {
  return items.flatMap((item) => (item.status === "done" && item.photo ? [item.photo.id] : []));
}

export type JournalPhotoUploads = ReturnType<typeof useJournalPhotoUploads>;

function failedPhotosMessage(failed: number) {
  return failed === 1
    ? "1 photo didn't upload. Retry it or remove it."
    : `${failed} photos didn't upload. Retry them or remove them.`;
}

export function appendPhotoFields(formData: FormData, photos: { changed: boolean; ids: number[] }) {
  if (!photos.changed) return;
  formData.set("photosChanged", "true");
  for (const id of photos.ids) formData.append("photo", String(id));
}

export function saveLabel(saving: boolean, uploads: JournalPhotoUploads, label: string) {
  const left = uploads.uploading;
  if (!saving || left === 0) return label;
  return `Saving… (${left} ${left === 1 ? "photo" : "photos"} left)`;
}

/** The form looks as it always has until a photo is picked. */
export function JournalPhotoPicker({
  uploads,
  needsDate = false,
  disabled = false,
}: {
  uploads: JournalPhotoUploads;
  /** An undated send has no journal entry to hold photos. */
  needsDate?: boolean;
  disabled?: boolean;
}) {
  const disabledReason = needsDate ? "Add a date to add photos" : undefined;
  const input = useRef<HTMLInputElement>(null);
  const full = uploads.items.length >= MAX_JOURNAL_PHOTOS_PER_ENTRY;
  const hint =
    disabledReason ??
    uploads.notice ??
    (uploads.uploadsLeft != null
      ? uploads.uploadsLeft === 0
        ? "That's this month's last upload."
        : `${uploads.uploadsLeft} ${uploads.uploadsLeft === 1 ? "upload" : "uploads"} left this month`
      : null);
  const count = uploads.items.length;
  return (
    <div className="flex flex-col items-start gap-2">
      {count > 0 && (
        <ul role="list" aria-label="Photos to save" className="flex flex-wrap gap-2">
          {uploads.items.map((item, index) => {
            const label = `Photo ${index + 1}`;
            return (
              <li key={item.key} className="relative size-16">
                <img
                  src={item.preview}
                  alt={`${label}${item.status === "working" ? ", uploading" : item.status === "failed" ? ", didn't upload" : ""}`}
                  className="size-16 rounded-lg bg-default object-cover"
                />
                {item.status === "working" && (
                  <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/40">
                    <span
                      aria-hidden
                      className="size-5 animate-spin rounded-full border-2 border-white/40 border-t-white motion-reduce:animate-none"
                    />
                  </span>
                )}
                {item.status === "failed" && (
                  <button
                    type="button"
                    onClick={() => uploads.retry(item.key)}
                    disabled={disabled || !item.source}
                    aria-label={`Retry ${label}${item.error ? `: ${item.error}` : ""}`}
                    title={item.error}
                    className="absolute inset-0 flex cursor-pointer items-center justify-center rounded-lg bg-danger/70 text-white focus-visible:status-focused"
                  >
                    <RotateCw aria-hidden className="size-5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => uploads.remove(item.key)}
                  disabled={disabled}
                  aria-label={`Remove ${label}`}
                  // A 44 px target around a small visible badge.
                  className="absolute -top-3.5 -right-3.5 flex size-11 cursor-pointer items-center justify-center focus-visible:status-focused"
                >
                  <span className="flex size-6 items-center justify-center rounded-full bg-foreground text-background shadow">
                    <X aria-hidden className="size-3.5" />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          size="sm"
          variant="ghost"
          isDisabled={disabled || full || disabledReason !== undefined || uploads.uploadsLeft === 0}
          onPress={() => input.current?.click()}
          className="-ml-2 gap-1.5"
        >
          <Camera aria-hidden className="size-4" />
          {full ? `${count} of ${MAX_JOURNAL_PHOTOS_PER_ENTRY} photos` : "Add photos"}
        </Button>
        {hint && <span className="text-xs text-muted">{hint}</span>}
      </div>
      <input
        ref={input}
        type="file"
        // No `capture`: phones offer the library and the camera together.
        accept="image/*"
        multiple
        hidden
        data-testid="journal-photo-input"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          uploads.add(files);
        }}
      />
    </div>
  );
}
