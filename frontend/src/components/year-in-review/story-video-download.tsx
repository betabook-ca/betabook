import { Button } from "@heroui/react";
import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { StorySlide } from "@/lib/year-in-review";

import { canMakeStoryVideo, renderStoryVideo, saveStoryVideo } from "./story-video";

type Status = "idle" | "rendering" | "error";

export type StoryVideo = {
  /** Null until the browser has been asked; false hides the option. */
  supported: boolean | null;
  status: Status;
  progress: number;
  start: () => void;
  cancel: () => void;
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
      await saveStoryVideo(blob, `betabook-${year}-year-in-review.mp4`);
      setStatus("idle");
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
  };
}

/** The download control. Hidden where the browser can't make an MP4. */
export function StoryVideoDownload({ video }: { video: StoryVideo }) {
  if (!video.supported) return null;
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
      <p className="max-w-xs text-xs opacity-80">
        {video.status === "error"
          ? "Couldn't make the video. Try again."
          : "Anyone you send this video to can keep it, even after you stop sharing your year."}
      </p>
    </div>
  );
}
