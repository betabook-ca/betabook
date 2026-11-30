import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { StorySlide } from "@/lib/year-in-review";

import { YearReviewStoryPlayer } from "./story-player";
import * as Video from "./story-video";
import { canMakeStoryVideo, renderStoryVideo, saveStoryVideo } from "./story-video";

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
  expect(await screen.findByRole("button", { name: "Download video" })).toBeInTheDocument();
  expect(screen.getByText(/can keep it, even after you stop sharing/)).toBeInTheDocument();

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

  await user.click(screen.getByRole("button", { name: "Cancel" }));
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
