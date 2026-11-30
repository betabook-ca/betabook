"use client";

import { Button, Modal, useOverlayState, type UseOverlayStateReturn } from "@heroui/react";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { formatDate } from "@/lib/format-date";
import type { JournalPhoto } from "@/lib/logbook-types";

/** Portraits taller than this are cropped on screen only; the stored photo and
 * the lightbox always show the whole picture. */
const TALLEST_INLINE_RATIO = 4 / 5;

/** Signed photo URLs expire. A failed photo asks the page to read itself
 * again, which signs fresh URLs. At most once a minute, so a photo that is
 * gone for good can't make the page reload in a loop. */
const REFRESH_INTERVAL_MS = 60_000;
let lastRefresh = Number.NEGATIVE_INFINITY;
function refreshExpiredPhotos() {
  const now = Date.now();
  if (now - lastRefresh < REFRESH_INTERVAL_MS) return;
  lastRefresh = now;
  window.dispatchEvent(new CustomEvent("betabook:router-refresh"));
}

function photoAlt(index: number, count: number, subject: string, date?: string | null) {
  const when = date ? `, ${formatDate(date)}` : "";
  return `Photo ${index + 1} of ${count} from ${subject}${when}`;
}

function inlineRatio(photo: JournalPhoto) {
  return Math.max(photo.width / photo.height, TALLEST_INLINE_RATIO);
}

function PhotoImage({
  photo,
  alt,
  className,
  style,
}: {
  photo: JournalPhoto;
  alt: string;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <img
      src={photo.url}
      alt={alt}
      width={photo.width}
      height={photo.height}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={refreshExpiredPhotos}
      className={clsx("bg-default object-cover", className)}
      style={style}
    />
  );
}

export function JournalPhotos({
  photos,
  subject,
  date,
  className,
}: {
  photos: readonly JournalPhoto[] | null | undefined;
  /** The climb, or "Training", for the alt text and the lightbox title. */
  subject: string;
  date?: string | null;
  className?: string;
}) {
  const state = useOverlayState();
  const [openAt, setOpenAt] = useState(0);
  if (!photos?.length) return null;
  const open = (index: number) => {
    setOpenAt(index);
    state.open();
  };
  const alt = (index: number) => photoAlt(index, photos.length, subject, date);

  return (
    <>
      {photos.length === 1 ? (
        <button
          type="button"
          onClick={() => open(0)}
          aria-label={`Open ${alt(0)}`}
          className={clsx(
            "relative z-10 block w-full max-w-md cursor-zoom-in overflow-hidden rounded-xl focus-visible:status-focused",
            className,
          )}
          style={{ aspectRatio: inlineRatio(photos[0]) }}
        >
          <PhotoImage photo={photos[0]} alt={alt(0)} className="size-full" />
        </button>
      ) : (
        <ul
          role="list"
          aria-label={`${photos.length} photos from ${subject}`}
          className={clsx(
            "relative z-10 -mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1",
            className,
          )}
        >
          {photos.map((photo, index) => (
            <li key={photo.id} className="relative max-w-[85%] shrink-0 snap-start">
              <button
                type="button"
                onClick={() => open(index)}
                aria-label={`Open ${alt(index)}`}
                className="block h-48 max-w-full cursor-zoom-in overflow-hidden rounded-xl focus-visible:status-focused sm:h-56"
                style={{ aspectRatio: inlineRatio(photo) }}
              >
                <PhotoImage photo={photo} alt={alt(index)} className="size-full" />
              </button>
              {index === 0 && (
                <span
                  aria-hidden
                  className="pointer-events-none absolute top-2 right-2 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white tabular-nums"
                >
                  1 / {photos.length}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <JournalPhotoLightbox
        photos={photos}
        startAt={openAt}
        state={state}
        subject={subject}
        date={date}
      />
    </>
  );
}

function JournalPhotoLightbox({
  photos,
  startAt,
  state,
  subject,
  date,
}: {
  photos: readonly JournalPhoto[];
  startAt: number;
  state: UseOverlayStateReturn;
  subject: string;
  date?: string | null;
}) {
  return (
    <Modal.Backdrop isOpen={state.isOpen} onOpenChange={state.setOpen}>
      <Modal.Container placement="center" scroll="inside">
        <LightboxContent photos={photos} startAt={startAt} subject={subject} date={date} />
      </Modal.Container>
    </Modal.Backdrop>
  );
}

function LightboxContent({
  photos,
  startAt,
  subject,
  date,
}: {
  photos: readonly JournalPhoto[];
  startAt: number;
  subject: string;
  date?: string | null;
}) {
  // Mounted fresh each time the lightbox opens, so it starts on the photo pressed.
  const [index, setIndex] = useState(startAt);
  const touchStart = useRef<number | null>(null);
  const photo = photos[index] ?? photos[0];
  const last = photos.length - 1;
  const go = (next: number) => setIndex(Math.min(last, Math.max(0, next)));
  const imageContainer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = imageContainer.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog) return;
    function pagePhoto(event: KeyboardEvent) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const delta = event.key === "ArrowLeft" ? -1 : 1;
      setIndex((current) => Math.min(last, Math.max(0, current + delta)));
    }
    dialog.addEventListener("keydown", pagePhoto);
    return () => dialog.removeEventListener("keydown", pagePhoto);
  }, [last]);
  return (
    <Modal.Dialog aria-label={subject} className="w-full max-w-4xl">
      <Modal.Header>
        <Modal.Heading className="break-words">{subject}</Modal.Heading>
        <Modal.CloseTrigger />
      </Modal.Header>
      <Modal.Body className="flex flex-col items-center gap-3">
        <div
          ref={imageContainer}
          className="flex w-full justify-center"
          onTouchStart={(event) => {
            touchStart.current = event.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(event) => {
            const start = touchStart.current;
            const end = event.changedTouches[0]?.clientX;
            touchStart.current = null;
            if (start == null || end == null || Math.abs(end - start) < 40) return;
            go(end < start ? index + 1 : index - 1);
          }}
        >
          <PhotoImage
            key={photo.id}
            photo={photo}
            alt={photoAlt(index, photos.length, subject, date)}
            className="h-auto max-h-[75dvh] w-auto max-w-full rounded-lg object-contain"
          />
        </div>
        {photos.length > 1 && (
          <div className="flex w-full items-center justify-between gap-3 border-t border-separator pt-3">
            <Button
              size="sm"
              variant="ghost"
              isDisabled={index === 0}
              onPress={() => go(index - 1)}
            >
              <ChevronLeft aria-hidden className="size-4" />
              Previous
            </Button>
            <span role="status" className="text-sm text-muted tabular-nums">
              {index + 1} of {photos.length}
            </span>
            <Button
              size="sm"
              variant="ghost"
              isDisabled={index === last}
              onPress={() => go(index + 1)}
            >
              Next
              <ChevronRight aria-hidden className="size-4" />
            </Button>
          </div>
        )}
      </Modal.Body>
    </Modal.Dialog>
  );
}
