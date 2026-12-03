import { Button, Tooltip } from "@heroui/react";
import { Download, Share, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { openShareSheet } from "@/hooks/use-native-share";
import type { StorySlide } from "@/lib/year-in-review";

import {
  canMakeStoryVideo,
  canShareStoryVideo,
  renderStoryVideo,
  saveStoryVideo,
} from "./story-video";

/** `ready`: made on a phone, waiting for a tap to open the share sheet. */
type Status = "idle" | "rendering" | "ready" | "error";

export type StoryVideo = {
  /** Null until the browser has been asked; false hides the option. */
  supported: boolean | null;
  status: Status;
  progress: number;
  start: () => void;
  cancel: () => void;
  /** Opens the share sheet with the made video, from its own tap. */
  share: () => void;
};

/**
 * Makes and saves the story as an MP4, for the owner only. One instance per
 * player, so the cover and the closing card show the same progress and a
 * render keeps going if the story is closed.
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
  const controller = useRef<AbortController | null>(null);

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

  useEffect(() => () => controller.current?.abort(), []);

  async function make() {
    const abort = new AbortController();
    controller.current = abort;
    setStatus("rendering");
    setProgress(0);
    try {
      const blob = await renderStoryVideo({
        slides,
        whose,
        onProgress: setProgress,
        signal: abort.signal,
      });
      const name = `betabook-${year}-year-in-review.mp4`;
      const made = new File([blob], name, { type: "video/mp4" });
      // Safari opens the share sheet only during a tap, and the render takes
      // seconds, so a phone waits for one more tap on Share.
      if (canShareStoryVideo(made)) {
        setFile(made);
        setStatus("ready");
      } else {
        saveStoryVideo(blob, name);
        setStatus("idle");
      }
    } catch (error) {
      setStatus(error instanceof DOMException && error.name === "AbortError" ? "idle" : "error");
    }
    if (controller.current === abort) controller.current = null;
  }

  return {
    supported: enabled ? supported : false,
    status,
    progress,
    start: () => {
      if (status !== "rendering") make().catch(() => setStatus("error"));
    },
    cancel: () => controller.current?.abort(),
    share: () => {
      if (!file) return;
      setStatus("idle");
      setFile(null);
      openShareSheet({ files: [file] }).catch(() => saveStoryVideo(file, file.name));
    },
  };
}

/** The download control. Hidden where the browser can't make an MP4. */
const ERROR_NOTE = "Couldn't make the video. Try again.";

/** Beside Play on the cover: the icon alone, named in a tooltip. */
function CompactDownload({ video }: { video: StoryVideo }) {
  const noteId = useId();
  if (video.status === "rendering")
    return (
      <span className="flex items-center gap-1">
        <span role="status" className="text-sm font-semibold tabular-nums">
          <span className="sr-only">Making your video… </span>
          {Math.round(video.progress * 100)}%
        </span>
        <Button
          isIconOnly
          variant="ghost"
          aria-label="Cancel the video"
          onPress={video.cancel}
          className="text-current"
        >
          <X aria-hidden className="size-5" />
        </Button>
      </span>
    );
  if (video.status === "ready")
    return (
      <Tooltip.Root delay={200}>
        <Button
          isIconOnly
          size="lg"
          aria-label="Share video"
          onPress={video.share}
          className="size-14 rounded-full bg-current/15 text-current"
        >
          <Share aria-hidden className="size-6" />
        </Button>
        <Tooltip.Content placement="bottom end">Share</Tooltip.Content>
      </Tooltip.Root>
    );
  const failed = video.status === "error";
  return (
    <Tooltip.Root delay={200}>
      {failed && (
        <span id={noteId} className="sr-only">
          {ERROR_NOTE}
        </span>
      )}
      <Button
        isIconOnly
        size="lg"
        aria-label="Download video"
        aria-describedby={failed ? noteId : undefined}
        onPress={video.start}
        className="size-14 rounded-full bg-current/15 text-current"
      >
        <Download aria-hidden className="size-6" />
      </Button>
      <Tooltip.Content placement="bottom end" className="max-w-xs break-normal">
        {failed ? ERROR_NOTE : "Download"}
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
  if (video.status === "rendering")
    return (
      <div className="flex flex-wrap items-center gap-3">
        <span role="status" className="text-sm font-medium tabular-nums">
          Making your video… {Math.round(video.progress * 100)}%
        </span>
        <Button size="sm" variant="ghost" onPress={video.cancel} className="text-current">
          Cancel
        </Button>
      </div>
    );
  if (video.status === "ready")
    return (
      <Button
        size="lg"
        variant="ghost"
        onPress={video.share}
        className="w-fit rounded-full bg-current/15 text-current"
      >
        <Share aria-hidden className="size-5" />
        Share video
      </Button>
    );
  return (
    <div className="flex flex-col gap-1.5">
      <Button
        size="lg"
        variant="ghost"
        onPress={video.start}
        className="w-fit rounded-full bg-current/15 text-current"
      >
        <Download aria-hidden className="size-5" />
        Download video
      </Button>
      {video.status === "error" && <p className="max-w-xs text-xs opacity-80">{ERROR_NOTE}</p>}
    </div>
  );
}
