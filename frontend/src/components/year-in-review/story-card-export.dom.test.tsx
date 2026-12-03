import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import * as NativeShare from "@/hooks/use-native-share";
import { canShareFiles, openShareSheet, useNativeShare } from "@/hooks/use-native-share";
import * as Download from "@/lib/download";
import { downloadBlob } from "@/lib/download";
import type { StorySlide } from "@/lib/year-in-review";

import { StoryCardExport } from "./story-card-export";
import * as Video from "./story-video";
import { renderStoryCard } from "./story-video";

vi.mock("@/hooks/use-native-share", () => ({
  canShareFiles: vi.fn<typeof NativeShare.canShareFiles>(),
  openShareSheet: vi.fn<typeof NativeShare.openShareSheet>(),
  useNativeShare: vi.fn<typeof NativeShare.useNativeShare>(),
}));
vi.mock("@/lib/download", () => ({ downloadBlob: vi.fn<typeof Download.downloadBlob>() }));
vi.mock("./story-video", async (original) => ({
  ...(await original<typeof Video>()),
  renderStoryCard: vi.fn<typeof Video.renderStoryCard>(),
}));

const SLIDE: StorySlide = { kind: "title", year: 2026 };

beforeEach(() => {
  vi.mocked(renderStoryCard).mockResolvedValue(new Blob(["png"], { type: "image/png" }));
  vi.mocked(openShareSheet).mockResolvedValue();
});

it("downloads the card's image where the browser can't share files", async () => {
  vi.mocked(useNativeShare).mockReturnValue(false);
  vi.mocked(canShareFiles).mockReturnValue(false);
  const user = userEvent.setup();
  render(<StoryCardExport slide={SLIDE} position={1} whose="Your" year={2026} />);

  const button = screen.getByRole("button", { name: "Download this card" });
  await vi.waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  expect(downloadBlob).toHaveBeenCalledWith(expect.any(File), "betabook-2026-01-title.png");
  expect(openShareSheet).not.toHaveBeenCalled();
});

it("opens the share sheet with the card's image on a phone that can share files", async () => {
  vi.mocked(useNativeShare).mockReturnValue(true);
  vi.mocked(canShareFiles).mockReturnValue(true);
  const user = userEvent.setup();
  render(<StoryCardExport slide={SLIDE} position={4} whose="Your" year={2026} />);

  const button = screen.getByRole("button", { name: "Share this card" });
  await vi.waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  const [data] = vi.mocked(openShareSheet).mock.calls[0];
  expect(data.files?.map((file) => [file.name, file.type])).toEqual([
    ["betabook-2026-04-title.png", "image/png"],
  ]);
  expect(downloadBlob).not.toHaveBeenCalled();
});

it("keeps the drawn image when the same card renders again", async () => {
  vi.mocked(useNativeShare).mockReturnValue(false);
  vi.mocked(canShareFiles).mockReturnValue(false);
  vi.mocked(renderStoryCard).mockClear();
  const { rerender } = render(
    <StoryCardExport slide={{ kind: "title", year: 2026 }} position={1} whose="Your" year={2026} />,
  );
  const button = screen.getByRole("button", { name: "Download this card" });
  await vi.waitFor(() => expect(button).toBeEnabled());

  // An equal card built afresh, as a parent re-render does.
  rerender(
    <StoryCardExport slide={{ kind: "title", year: 2026 }} position={1} whose="Your" year={2026} />,
  );
  expect(button).toBeEnabled();
  expect(renderStoryCard).toHaveBeenCalledOnce();
});
