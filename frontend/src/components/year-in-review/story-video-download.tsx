import { Button, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import { Download, Share } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { openShareSheet } from "@/hooks/use-native-share";
import type { StorySlide } from "@/lib/year-in-review";

import {
  canMakeStoryVideo,
  canShareStoryVideo,
  renderStoryVideo,
  saveStoryVideo,
} from "./story-video";

/** `ready`: made, and kept for every later tap. */
type Status = "idle" | "preparing" | "ready" | "error";

export type StoryVideo = {
  /** Null until the browser has been asked; false hides the option. */
  supported: boolean | null;
  status: Status;
  progress: number;
  /** Phones hand the file to the share sheet and never offer a download. */
  shares: boolean;
  /** Made on a phone and not shared yet. The tap that started it can't
   * open the share sheet, so the next one does, and the page says so. */
  waiting: boolean;
  /** Makes the video on the first tap (or after a failure); later taps
   * share or save the one already made. Does nothing while it's made. */
  press: () => void;
};

const FILE_TYPE = "video/mp4";

/**
 * Makes the story as an MP4 for the owner only, once per visit, when they
 * first ask for it. The file is kept, so sharing it again or saving it
 * after the share sheet closes doesn't make it again. One instance per
 * player, so the cover and the closing card show the same state.
 */
export function useStoryVideo({
  slides,
  whose,
  year,
  enabled,
}: {
  slides: StorySlide[];
  whose: string;
  year: number;
  enabled: boolean;
}): StoryVideo {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [progress, setProgress] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [waiting, setWaiting] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const name = `betabook-${year}-year-in-review.mp4`;

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    async function check() {
      const result = await canMakeStoryVideo();
      if (active) setSupported(result);
    }
    check().catch(() => null);
    return () => {
      active = false;
    };
  }, [enabled]);

  // A render still running when the page closes is thrown away.
  useEffect(() => () => controller.current?.abort(), []);

  // Asked with an empty file, so a phone shows Share before the video exists.
  const [shares] = useState(() =>
    typeof window === "undefined"
      ? false
      : canShareStoryVideo(new File([], name, { type: FILE_TYPE })),
  );

  async function make() {
    const abort = new AbortController();
    controller.current = abort;
    setStatus("preparing");
    setProgress(0);
    try {
      const blob = await renderStoryVideo({
        slides,
        whose,
        onProgress: setProgress,
        signal: abort.signal,
      });
      // The render may finish after the page closed: its last steps don't
      // check the signal. Nothing is kept or saved then.
      if (abort.signal.aborted) return;
      const made = new File([blob], name, { type: FILE_TYPE });
      setFile(made);
      setStatus("ready");
      // A computer saves it at once. A phone waits for the next tap: Safari
      // opens the share sheet only while a tap is being handled, and the
      // render outlasts the first one.
      if (shares) setWaiting(true);
      else saveStoryVideo(made, made.name);
    } catch {
      if (!abort.signal.aborted) setStatus("error");
    }
    if (controller.current === abort) controller.current = null;
  }

  return {
    supported: enabled ? supported : false,
    status,
    progress,
    shares,
    waiting,
    press: () => {
      if (status === "preparing") return;
      if (!file) {
        void make();
        return;
      }
      if (shares) {
        setWaiting(false);
        openShareSheet({ files: [file] }).catch(() => saveStoryVideo(file, file.name));
      } else saveStoryVideo(file, file.name);
    },
  };
}

const ERROR_NOTE = "Couldn't make the video. Try again.";
/** The closing card names its button; the cover's is an icon. */
const READY_NOTE = "Your video is ready. Tap Share video.";
const READY_TOOLTIP = "Your video is ready. Tap to share it.";

function preparingNote(video: StoryVideo) {
  return `Preparing video… ${Math.round(video.progress * 100)}%`;
}

/** Beside Play on the cover: the icon alone, named in a tooltip. Greyed out
 * while the video is made; a tap shows why, since phones have no hover. */
function CompactDownload({ video }: { video: StoryVideo }) {
  const noteId = useId();
  const [open, setOpen] = useState(false);
  const preparing = video.status === "preparing";
  const failed = video.status === "error";
  const Icon = video.shares ? Share : Download;
  const label = video.shares ? "Share video" : "Download video";
  // Read out with the button; the tooltip adds the progress.
  const description = preparing
    ? "Preparing video"
    : failed
      ? ERROR_NOTE
      : video.waiting
        ? READY_TOOLTIP
        : null;
  const note = preparing
    ? preparingNote(video)
    : (description ?? (video.shares ? "Share" : "Download"));
  return (
    <Tooltip.Root delay={200} isOpen={open} onOpenChange={setOpen}>
      {description && (
        <span id={noteId} className="sr-only">
          {description}
        </span>
      )}
      {/* Greyed by hand, not aria-disabled: HeroUI turns off pointer events
       * on a disabled button, so a tap could never open the tooltip. */}
      <Button
        isIconOnly
        size="lg"
        aria-label={label}
        aria-describedby={description ? noteId : undefined}
        onPress={() => {
          // The tap that starts the video keeps the tooltip up, so its
          // progress shows; later taps while it's made bring it back.
          if (video.status !== "ready") setOpen(true);
          video.press();
        }}
        className={clsx(
          "size-14 rounded-full bg-current/15 text-current transition-opacity",
          preparing && "cursor-default opacity-50",
        )}
      >
        <Icon aria-hidden className="size-6" />
      </Button>
      <Tooltip.Content placement="bottom end" className="max-w-xs break-normal tabular-nums">
        {note}
      </Tooltip.Content>
    </Tooltip.Root>
  );
}

export function StoryVideoDownload({
  video,
  compact = false,
}: {
  video: StoryVideo;
  /** The cover's icon-only control. */
  compact?: boolean;
}) {
  if (!video.supported) return null;
  if (compact) return <CompactDownload video={video} />;
  const preparing = video.status === "preparing";
  const Icon = video.shares ? Share : Download;
  const status = preparing ? preparingNote(video) : video.waiting ? READY_NOTE : null;
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        size="lg"
        variant="ghost"
        isDisabled={preparing}
        onPress={video.press}
        className="w-fit rounded-full bg-current/15 text-current"
      >
        <Icon aria-hidden className="size-5" />
        {video.shares ? "Share video" : "Download video"}
      </Button>
      {/* One live region for progress and then "ready", so the change is
       * read out where the progress was; hidden while it's empty. */}
      <p role="status" className="max-w-xs text-xs tabular-nums opacity-80 empty:hidden">
        {status}
      </p>
      {video.status === "error" && <p className="max-w-xs text-xs opacity-80">{ERROR_NOTE}</p>}
    </div>
  );
}
