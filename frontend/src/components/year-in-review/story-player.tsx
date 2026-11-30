import { Button, Modal, useOverlayState } from "@heroui/react";
import { clsx } from "clsx";
import { Pause, Play, X } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";

import type { StorySlide } from "@/lib/year-in-review";

import { SlideContent, slideTheme } from "./story-slides";
import { StoryVideoDownload, useStoryVideo } from "./story-video-download";

import styles from "./story-player.module.css";

/** How long each card plays before the next one. */
export const SLIDE_MS = 5000;
/** A press shorter than this is a tap; longer holds the story. */
const HOLD_MS = 250;

/**
 * The cards, one at a time, with Instagram-style progress segments. The
 * current segment's fill is a CSS animation; its end moves on, so pausing it
 * pauses the story and reduced motion (no animation) leaves the reader to
 * tap through. Tapping the left third goes back, anywhere else forward, and
 * holding pauses. Arrow keys and space work too, and Back, Next and Pause
 * are real buttons.
 */
export function StoryStage({
  slides,
  whose,
  onClose,
  closingExtra,
}: {
  slides: StorySlide[];
  whose: string;
  onClose: () => void;
  /** Shown on the closing card, under its buttons. */
  closingExtra?: ReactNode;
}) {
  const [index, setIndex] = useState(0);
  // Bumped by "Watch again", so the first card remounts and replays.
  const [round, setRound] = useState(0);
  const [held, setHeld] = useState(false);
  const [paused, setPaused] = useState(false);
  const pressedAt = useRef(0);
  const slide = slides[index];
  const last = index === slides.length - 1;

  function go(step: number) {
    const next = index + step;
    if (next < 0) return;
    if (next >= slides.length) onClose();
    else setIndex(next);
  }
  function replay() {
    setIndex(0);
    setRound(round + 1);
    setPaused(false);
  }
  function press(event: PointerEvent) {
    if ((event.target as HTMLElement).closest("button")) return;
    pressedAt.current = performance.now();
    setHeld(true);
  }
  function release(event: PointerEvent<HTMLDivElement>) {
    if (!held) return;
    setHeld(false);
    if (performance.now() - pressedAt.current > HOLD_MS) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    go(event.clientX - bounds.left < bounds.width / 3 ? -1 : 1);
  }
  // The dialog owns focus, so the story listens on the window while open.
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "ArrowRight") go(1);
    else if (event.key === "ArrowLeft") go(-1);
    else if (event.key === " ") setPaused(!paused);
    else return;
    event.preventDefault();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  if (!slide) return null;

  return (
    <div
      role="group"
      aria-roledescription="story"
      aria-label={`${whose} year in climbing, card ${index + 1} of ${slides.length}`}
      className={clsx(
        "relative flex h-full w-full touch-none flex-col overflow-hidden select-none",
        slideTheme(slide),
        (held || paused || last) && styles.paused,
      )}
    >
      <div className="relative z-20 flex gap-1 px-3 pt-3" aria-hidden="true">
        {slides.map((each, position) => (
          // Each kind of card appears once in a story.
          <span key={each.kind} className="h-1 flex-1 overflow-hidden rounded-full bg-current/30">
            {position < index && <span className="block h-full w-full bg-current" />}
            {position === index && !last && (
              <span
                key={`${round}-${each.kind}`}
                className={clsx(styles.progress, "block h-full bg-current")}
                style={{ "--ms": `${SLIDE_MS}ms` } as CSSProperties}
                onAnimationEnd={() => go(1)}
              />
            )}
            {position === index && last && <span className="block h-full w-full bg-current" />}
          </span>
        ))}
      </div>
      <div className="relative z-20 flex justify-end gap-1 px-2 pt-2">
        <Button
          isIconOnly
          variant="ghost"
          aria-label={paused ? "Play" : "Pause"}
          onPress={() => setPaused(!paused)}
          className="text-current"
        >
          {paused ? (
            <Play aria-hidden className="size-5" />
          ) : (
            <Pause aria-hidden className="size-5" />
          )}
        </Button>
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
      {/* Taps and holds are a pointer shortcut; Back, Next and Pause below
       * are the same actions for keyboard and screen readers. */}
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div
        className="relative flex flex-1 flex-col justify-center gap-5 px-7 pb-14"
        onPointerDown={press}
        onPointerUp={release}
        onPointerCancel={() => setHeld(false)}
        onPointerLeave={() => setHeld(false)}
      >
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
      <div className="absolute right-3 bottom-3 z-20 flex gap-1">
        <Button
          size="sm"
          variant="ghost"
          isDisabled={index === 0}
          onPress={() => go(-1)}
          className="text-current"
        >
          Back
        </Button>
        {!last && (
          <Button size="sm" variant="ghost" onPress={() => go(1)} className="text-current">
            Next
          </Button>
        )}
      </div>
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
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <span
            className={clsx(
              styles.drift,
              "absolute -top-12 right-24 size-40 rounded-full bg-current opacity-10",
            )}
          />
          <span
            className={clsx(
              styles.drift,
              "absolute -bottom-14 left-1/3 size-32 rounded-[40%] bg-current opacity-[0.08]",
            )}
          />
        </div>
        <div className="relative flex min-w-0 flex-col gap-1">
          <span className="text-xs font-semibold tracking-widest uppercase opacity-80">
            Year in review
          </span>
          <span className="font-display text-4xl font-semibold">{year}, the story</span>
          <span className="text-sm opacity-80">
            {slides.length} cards · about {Math.round((slides.length * SLIDE_MS) / 1000)} seconds
          </span>
        </div>
        <div className="relative flex shrink-0 flex-col items-end gap-3">
          <Button
            size="lg"
            onPress={state.open}
            className="rounded-full bg-[var(--palette-paper)] text-[var(--palette-ink)]"
          >
            <Play aria-hidden className="size-5 fill-current" />
            Play
          </Button>
        </div>
      </section>
      {video.supported && (
        <div className="-mt-3 flex justify-end">
          <StoryVideoDownload video={video} />
        </div>
      )}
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
            />
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
