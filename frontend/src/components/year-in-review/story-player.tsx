import { Button, Modal, useOverlayState } from "@heroui/react";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight, Play, X } from "lucide-react";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";

import type { StorySlide } from "@/lib/year-in-review";
import { COVER_ART } from "@/lib/year-in-review/story-art";

import { StoryCardExport } from "./story-card-export";
import { SlideContent, slideTheme, StoryArt } from "./story-slides";
import { StoryVideoDownload, useStoryVideo } from "./story-video-download";

import styles from "./story-player.module.css";

/**
 * The cards, one at a time; the reader moves on, nothing advances by
 * itself. Arrow strips on the left and right edges (and the arrow keys) go
 * back and forward; segments along the top show where the reader is.
 */
export function StoryStage({
  slides,
  whose,
  onClose,
  closingExtra,
  cardExport,
}: {
  slides: StorySlide[];
  whose: string;
  onClose: () => void;
  /** Shown on the closing card, under its buttons. */
  closingExtra?: ReactNode;
  /** Offers the card on screen as an image, beside Close. */
  cardExport?: { year: number };
}) {
  const [index, setIndex] = useState(0);
  // Bumped by "Watch again", so the first card remounts and replays.
  const [round, setRound] = useState(0);
  const slide = slides[index];
  const first = index === 0;
  const last = index === slides.length - 1;

  function go(step: number) {
    const next = index + step;
    if (next >= 0 && next < slides.length) setIndex(next);
  }
  function replay() {
    setIndex(0);
    setRound(round + 1);
  }
  // The dialog owns focus, so the story listens on the window while open.
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "ArrowRight") go(1);
    else if (event.key === "ArrowLeft") go(-1);
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  if (!slide) return null;

  const edge =
    "absolute inset-y-0 z-10 flex h-full w-10 min-w-0 items-center justify-center rounded-none bg-transparent text-current opacity-60 hover:opacity-100 data-[hovered=true]:bg-transparent data-[pressed=true]:bg-transparent data-[focus-visible=true]:opacity-100";
  return (
    <div
      role="group"
      aria-roledescription="story"
      aria-label={`${whose} year in climbing, card ${index + 1} of ${slides.length}`}
      className={clsx(
        "relative flex h-full w-full flex-col overflow-hidden select-none",
        slideTheme(slide),
      )}
    >
      <div className="relative z-20 flex gap-1 px-3 pt-3" aria-hidden="true">
        {slides.map((each, position) => (
          // Each kind of card appears once in a story.
          <span
            key={each.kind}
            className={clsx(
              "h-1 flex-1 rounded-full bg-current",
              position <= index ? "opacity-100" : "opacity-30",
            )}
          />
        ))}
      </div>
      <div className="relative z-20 flex justify-end gap-1 px-2 pt-2">
        {cardExport && (
          <StoryCardExport
            slide={slide}
            position={index + 1}
            whose={whose}
            year={cardExport.year}
          />
        )}
        <Button
          isIconOnly
          variant="ghost"
          aria-label="Close"
          onPress={onClose}
          className="text-current"
        >
          <X aria-hidden className="size-5" />
        </Button>
      </div>
      <div className="relative flex flex-1 flex-col justify-center gap-5 px-12 pb-14">
        <div key={`${round}-${slide.kind}`} className="contents">
          <SlideContent
            slide={slide}
            whose={whose}
            onReplay={replay}
            onClose={onClose}
            extra={closingExtra}
          />
        </div>
      </div>
      <div className="sr-only" aria-live="polite">
        Card {index + 1} of {slides.length}
      </div>
      {!first && (
        <Button
          isIconOnly
          variant="ghost"
          aria-label="Previous card"
          onPress={() => go(-1)}
          className={clsx(edge, "left-0")}
        >
          <ChevronLeft aria-hidden className="size-5" />
        </Button>
      )}
      {!last && (
        <Button
          isIconOnly
          variant="ghost"
          aria-label="Next card"
          onPress={() => go(1)}
          className={clsx(edge, "right-0")}
        >
          <ChevronRight aria-hidden className="size-5" />
        </Button>
      )}
    </div>
  );
}

/**
 * The playable recap: a cover card at the top of the page, and the story in
 * a dialog once Play is pressed, never on its own. Full screen on phones, a
 * 9:16 card from `md` up. No sound.
 */
export function YearReviewStoryPlayer({
  slides,
  year,
  whose,
  canDownload = false,
}: {
  slides: StorySlide[];
  year: number;
  /** "Your" on the owner's page, the owner's name on a link. */
  whose: string;
  /** Owner only: a file escapes the link's expiry and revocation. */
  canDownload?: boolean;
}) {
  const state = useOverlayState();
  const video = useStoryVideo({ slides, whose, year, enabled: canDownload && slides.length > 0 });
  if (slides.length === 0) return null;
  return (
    <>
      <section
        aria-label={`Play ${whose === "Your" ? "your" : whose} ${year} story`}
        className={clsx(
          styles.rust,
          "relative flex items-center justify-between gap-4 overflow-hidden rounded-panel px-6 py-6",
        )}
      >
        <StoryArt art={COVER_ART} />
        <div className="relative flex min-w-0 flex-col gap-1">
          <span className="text-xs font-semibold tracking-widest uppercase opacity-80">
            Year in review
          </span>
          <span className="font-display text-4xl font-semibold">{year}, the story</span>
        </div>
        <div className="relative flex shrink-0 items-center gap-2">
          <Button
            isIconOnly
            size="lg"
            aria-label="Play"
            onPress={state.open}
            className="size-14 rounded-full bg-[var(--palette-paper)] text-[var(--palette-ink)]"
          >
            <Play aria-hidden className="size-6 translate-x-0.5 fill-current" />
          </Button>
          {video.supported && <StoryVideoDownload video={video} compact />}
        </div>
      </section>
      <Modal.Backdrop isOpen={state.isOpen} onOpenChange={state.setOpen}>
        <Modal.Container placement="center" className="max-md:p-0">
          <Modal.Dialog
            aria-label={`${whose} ${year} in climbing`}
            className="h-svh w-screen max-w-none overflow-hidden rounded-none p-0 md:aspect-[9/16] md:h-[min(90svh,52rem)] md:w-auto md:rounded-panel"
          >
            <StoryStage
              slides={slides}
              whose={whose}
              onClose={state.close}
              closingExtra={video.supported ? <StoryVideoDownload video={video} /> : null}
              cardExport={canDownload ? { year } : undefined}
            />
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
