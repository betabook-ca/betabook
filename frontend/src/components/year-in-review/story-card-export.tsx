import { Button } from "@heroui/react";
import { Download, Share } from "lucide-react";
import { useEffect, useState } from "react";

import { canShareFiles, openShareSheet, useNativeShare } from "@/hooks/use-native-share";
import { downloadBlob } from "@/lib/download";
import type { StorySlide } from "@/lib/year-in-review";

import { renderStoryCard, storyCardFileName } from "./story-video";

type Drawn = { key: string; file: File };

/**
 * One card as a 1080×1920 PNG, drawn like the video's frame once the card
 * has settled. Phones that can share files get the share sheet; everything
 * else downloads it. The image is drawn when the card shows, because Safari
 * only opens the share sheet while the tap is still being handled.
 */
export function StoryCardExport({
  slide,
  position,
  whose,
  year,
}: {
  slide: StorySlide;
  /** The card's place in the story, from 1, for the file name. */
  position: number;
  whose: string;
  year: number;
}) {
  const nativeShare = useNativeShare();
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [failed, setFailed] = useState(false);

  // The card's content, so a re-render that rebuilds an equal slide doesn't
  // redraw the image or turn the button off while it does.
  const key = JSON.stringify(slide);

  useEffect(() => {
    let current = true;
    const card = JSON.parse(key) as StorySlide;
    async function draw() {
      try {
        const blob = await renderStoryCard({ slide: card, whose });
        if (!current) return;
        const name = storyCardFileName(year, position, card.kind);
        setDrawn({ key, file: new File([blob], name, { type: "image/png" }) });
        setFailed(false);
      } catch {
        if (current) setFailed(true);
      }
    }
    void draw();
    return () => {
      current = false;
    };
  }, [key, whose, year, position]);

  // A file drawn for the previous card must not go out under this one.
  const file = drawn?.key === key ? drawn.file : null;
  const share = nativeShare && canShareFiles();

  async function hand(ready: File) {
    if (!share) {
      downloadBlob(ready, ready.name);
      return;
    }
    try {
      await openShareSheet({ files: [ready] });
    } catch {
      downloadBlob(ready, ready.name);
    }
  }

  if (failed) return null;
  return (
    <Button
      isIconOnly
      variant="ghost"
      aria-label={share ? "Share this card" : "Download this card"}
      isDisabled={!file}
      onPress={() => file && hand(file)}
      className="text-current"
    >
      {share ? (
        <Share aria-hidden className="size-5" />
      ) : (
        <Download aria-hidden className="size-5" />
      )}
    </Button>
  );
}
