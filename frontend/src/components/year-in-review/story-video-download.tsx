import { Button, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import { Download, Share } from "lucide-react";
import { useEffect, useEffectEvent, useId, useState } from "react";

import { openShareSheet } from "@/hooks/use-native-share";
import type { StorySlide } from "@/lib/year-in-review";

import {
  canMakeStoryVideo,
  canShareStoryVideo,
  renderStoryVideo,
  saveStoryVideo,
} from "./story-video";

/** `preparing` starts as soon as the owner's page opens, so the file is
 * ready by the time they reach for it. */
type Status = "preparing" | "ready" | "error";

export type StoryVideo = {
  /** Null until the browser has been asked; false hides the option. */
  supported: boolean | null;
  status: Status;
  progress: number;
  /** Phones hand the file to the share sheet; other browsers save it. */
  shares: boolean;
  /** Shares or saves the made video, from its own tap, as often as asked. */
  deliver: () => void;
  /** Makes the video again after a failure. */
  retry: () => void;
};

const FILE_TYPE = "video/mp4";

/**
 * Makes the story as an MP4 for the owner only, once per visit, starting
 * when the page opens. The file is kept, so sharing it again or saving it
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
  const [status, setStatus] = useState<Status>("preparing");
  const [progress, setProgress] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [attempt, setAttempt] = useState(0);
  const name = `betabook-${year}-year-in-review.mp4`;
  // The slides are rebuilt on every render, so they mustn't restart the
  // video; it is drawn from the latest ones when it starts.
  const draw = useEffectEvent((signal: AbortSignal) =>
    renderStoryVideo({ slides, whose, onProgress: setProgress, signal }),
  );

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

  useEffect(() => {
    if (!enabled || supported !== true) return;
    const abort = new AbortController();
    async function make() {
      setStatus("preparing");
      setProgress(0);
      try {
        const blob = await draw(abort.signal);
        setFile(new File([blob], name, { type: FILE_TYPE }));
        setStatus("ready");
      } catch {
        if (!abort.signal.aborted) setStatus("error");
      }
    }
    void make();
    return () => abort.abort();
  }, [enabled, supported, attempt, name]);

  // Asked with an empty file, so the icon is right before the video exists.
  const [shares] = useState(() =>
    typeof window === "undefined"
      ? false
      : canShareStoryVideo(new File([], name, { type: FILE_TYPE })),
  );

  return {
    supported: enabled ? supported : false,
    status,
    progress,
    shares,
    deliver: () => {
      if (!file) return;
      // Safari opens the share sheet only during a tap, which is why the
      // file is made ahead of it.
      if (shares) openShareSheet({ files: [file] }).catch(() => saveStoryVideo(file, file.name));
      else saveStoryVideo(file, file.name);
    },
    retry: () => {
      if (status === "error") setAttempt((count) => count + 1);
    },
  };
}

const ERROR_NOTE = "Couldn't make the video. Try again.";

function preparingNote(video: StoryVideo) {
  return `Preparing download… ${Math.round(video.progress * 100)}%`;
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
  const note = preparing
    ? preparingNote(video)
    : failed
      ? ERROR_NOTE
      : video.shares
        ? "Share"
        : "Download";
  return (
    <Tooltip.Root delay={200} isOpen={open} onOpenChange={setOpen}>
      {(preparing || failed) && (
        <span id={noteId} className="sr-only">
          {preparing ? "Preparing download" : ERROR_NOTE}
        </span>
      )}
      {/* Greyed by hand, not aria-disabled: HeroUI turns off pointer events
       * on a disabled button, so a tap could never open the tooltip. */}
      <Button
        isIconOnly
        size="lg"
        aria-label={label}
        aria-describedby={preparing || failed ? noteId : undefined}
        onPress={() => {
          if (preparing) setOpen(true);
          else if (failed) video.retry();
          else video.deliver();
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
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        size="lg"
        variant="ghost"
        isDisabled={preparing}
        onPress={video.status === "error" ? video.retry : video.deliver}
        className="w-fit rounded-full bg-current/15 text-current"
      >
        <Icon aria-hidden className="size-5" />
        {video.shares ? "Share video" : "Download video"}
      </Button>
      {preparing && (
        <p role="status" className="max-w-xs text-xs tabular-nums opacity-80">
          {preparingNote(video)}
        </p>
      )}
      {video.status === "error" && <p className="max-w-xs text-xs opacity-80">{ERROR_NOTE}</p>}
    </div>
  );
}
