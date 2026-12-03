import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { StorySlide } from "@/lib/year-in-review";

import { YearReviewStoryPlayer } from "./story-player";
import * as Video from "./story-video";
import { canMakeStoryVideo, renderStoryVideo, saveStoryVideo } from "./story-video";
import { StoryVideoDownload, type StoryVideo } from "./story-video-download";

vi.mock("./story-video", () => ({
  canMakeStoryVideo: vi.fn<typeof Video.canMakeStoryVideo>(),
  renderStoryVideo: vi.fn<typeof Video.renderStoryVideo>(),
  saveStoryVideo: vi.fn<typeof Video.saveStoryVideo>(),
}));

const SLIDES: StorySlide[] = [
  { kind: "title", year: 2026 },
  { kind: "outro", year: 2026 },
];

beforeEach(() => {
  vi.mocked(canMakeStoryVideo).mockResolvedValue(true);
  vi.mocked(saveStoryVideo).mockResolvedValue();
});

it("offers the download to the owner only, and only where the browser can make an MP4", async () => {
  const { rerender } = render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Ada's" />);
  await act(async () => {});
  expect(screen.queryByRole("button", { name: "Download video" })).not.toBeInTheDocument();

  rerender(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  // Icon only on the cover; what a file means is said on the button itself.
  const download = await screen.findByRole("button", { name: "Download video" });
  expect(download).toHaveAccessibleDescription(/can keep it, even after you stop sharing/);

  vi.mocked(canMakeStoryVideo).mockResolvedValue(false);
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  await act(async () => {});
  expect(screen.getAllByRole("button", { name: "Download video" })).toHaveLength(1);
});

it("shows progress while it renders, saves the file, and can be cancelled", async () => {
  const user = userEvent.setup();
  let finish: (blob: Blob) => void = () => {};
  vi.mocked(renderStoryVideo).mockImplementation(({ onProgress, signal }) => {
    onProgress(0.4);
    return new Promise((resolve, reject) => {
      finish = resolve;
      signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")));
    });
  });
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  await user.click(await screen.findByRole("button", { name: "Download video" }));
  expect(screen.getByRole("status")).toHaveTextContent("Making your video… 40%");

  await user.click(screen.getByRole("button", { name: "Cancel the video" }));
  expect(await screen.findByRole("button", { name: "Download video" })).toBeInTheDocument();
  expect(saveStoryVideo).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Download video" }));
  const blob = new Blob(["mp4"], { type: "video/mp4" });
  await act(async () => finish(blob));
  await waitFor(() =>
    expect(saveStoryVideo).toHaveBeenCalledWith(blob, "betabook-2026-year-in-review.mp4"),
  );
  expect(screen.getByRole("button", { name: "Download video" })).toBeInTheDocument();
});

it("keeps the closing card's download to the button alone", () => {
  const video: StoryVideo = {
    supported: true,
    status: "idle",
    progress: 0,
    start: vi.fn<() => void>(),
    cancel: vi.fn<() => void>(),
  };
  render(<StoryVideoDownload video={video} />);
  expect(screen.getByRole("button", { name: "Download video" })).toBeInTheDocument();
  expect(screen.queryByText(/can keep it/)).not.toBeInTheDocument();
});
