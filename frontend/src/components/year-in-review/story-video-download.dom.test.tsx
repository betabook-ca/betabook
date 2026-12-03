import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import * as NativeShare from "@/hooks/use-native-share";
import { openShareSheet } from "@/hooks/use-native-share";
import type { StorySlide } from "@/lib/year-in-review";

import { YearReviewStoryPlayer } from "./story-player";
import * as Video from "./story-video";
import {
  canMakeStoryVideo,
  canShareStoryVideo,
  renderStoryVideo,
  saveStoryVideo,
} from "./story-video";
import { StoryVideoDownload, type StoryVideo } from "./story-video-download";

vi.mock("@/hooks/use-native-share", () => ({
  openShareSheet: vi.fn<typeof NativeShare.openShareSheet>(),
}));
vi.mock("./story-video", () => ({
  canMakeStoryVideo: vi.fn<typeof Video.canMakeStoryVideo>(),
  canShareStoryVideo: vi.fn<typeof Video.canShareStoryVideo>(),
  renderStoryVideo: vi.fn<typeof Video.renderStoryVideo>(),
  saveStoryVideo: vi.fn<typeof Video.saveStoryVideo>(),
}));

const SLIDES: StorySlide[] = [
  { kind: "title", year: 2026 },
  { kind: "outro", year: 2026 },
];
const BLOB = new Blob(["mp4"], { type: "video/mp4" });

beforeEach(() => {
  vi.mocked(canMakeStoryVideo).mockResolvedValue(true);
  vi.mocked(canShareStoryVideo).mockReturnValue(false);
  vi.mocked(openShareSheet).mockResolvedValue();
  vi.mocked(renderStoryVideo).mockResolvedValue(BLOB);
});

/** A render that reports 40% and then waits to be finished or failed. */
function holdRender() {
  const held = { finish: (_blob: Blob) => {}, fail: () => {} };
  vi.mocked(renderStoryVideo).mockImplementation(({ onProgress }) => {
    onProgress(0.4);
    return new Promise((resolve, reject) => {
      held.finish = resolve;
      held.fail = () => reject(new Error("encoder"));
    });
  });
  return held;
}

it("offers the download to the owner only, and only where the browser can make an MP4", async () => {
  const { rerender } = render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Ada's" />);
  await act(async () => {});
  expect(screen.queryByRole("button", { name: "Download video" })).not.toBeInTheDocument();
  expect(renderStoryVideo).not.toHaveBeenCalled();

  rerender(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  expect(await screen.findByRole("button", { name: "Download video" })).toBeInTheDocument();

  vi.mocked(canMakeStoryVideo).mockResolvedValue(false);
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  await act(async () => {});
  expect(screen.getAllByRole("button", { name: "Download video" })).toHaveLength(1);
});

it("starts making the video when the page opens, greyed out until it's ready", async () => {
  const held = holdRender();
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  const download = await screen.findByRole("button", { name: "Download video" });
  await waitFor(() => expect(renderStoryVideo).toHaveBeenCalledTimes(1));
  expect(download).toHaveAccessibleDescription("Preparing download");
  // Greyed out, but never aria-disabled: HeroUI then ignores the tap.
  expect(download).not.toHaveAttribute("aria-disabled");

  // A tap explains the wait instead of starting anything.
  await user.click(download);
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Preparing download… 40%");
  expect(saveStoryVideo).not.toHaveBeenCalled();

  await act(async () => held.finish(BLOB));
  // The tooltip still open from that tap now names the action.
  await waitFor(() => expect(screen.getByRole("tooltip")).toHaveTextContent(/^Download$/));
});

it("saves the one video as often as asked", async () => {
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  const download = await screen.findByRole("button", { name: "Download video" });
  await waitFor(() => expect(download).not.toHaveAccessibleDescription());

  await user.click(download);
  await user.click(download);
  expect(saveStoryVideo).toHaveBeenCalledTimes(2);
  expect(vi.mocked(saveStoryVideo).mock.calls[0][1]).toBe("betabook-2026-year-in-review.mp4");
  expect(renderStoryVideo).toHaveBeenCalledTimes(1);
});

it("on a phone, shares the made video from a tap, and again after the sheet closes", async () => {
  vi.mocked(canShareStoryVideo).mockReturnValue(true);
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  // Share from the start, so the icon doesn't change under the climber.
  const share = await screen.findByRole("button", { name: "Share video" });
  await waitFor(() => expect(share).not.toHaveAccessibleDescription());
  expect(openShareSheet).not.toHaveBeenCalled();

  await user.click(share);
  await user.click(screen.getByRole("button", { name: "Share video" }));
  const calls = vi.mocked(openShareSheet).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[0][0].files?.map((file) => [file.name, file.type])).toEqual([
    ["betabook-2026-year-in-review.mp4", "video/mp4"],
  ]);
  expect(calls[1][0].files?.[0]).toBe(calls[0][0].files?.[0]);
  expect(renderStoryVideo).toHaveBeenCalledTimes(1);
  expect(saveStoryVideo).not.toHaveBeenCalled();
});

it("makes the video again from a tap after it fails", async () => {
  const held = holdRender();
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  const download = await screen.findByRole("button", { name: "Download video" });
  await waitFor(() => expect(renderStoryVideo).toHaveBeenCalledTimes(1));
  await act(async () => held.fail());
  await waitFor(() =>
    expect(download).toHaveAccessibleDescription("Couldn't make the video. Try again."),
  );

  vi.mocked(renderStoryVideo).mockResolvedValue(BLOB);
  await user.click(download);
  await waitFor(() => expect(download).not.toHaveAccessibleDescription());
  expect(renderStoryVideo).toHaveBeenCalledTimes(2);
  expect(saveStoryVideo).not.toHaveBeenCalled();
});

it("keeps the closing card's download to the button and its progress", () => {
  const video: StoryVideo = {
    supported: true,
    status: "preparing",
    progress: 0.25,
    shares: false,
    deliver: vi.fn<() => void>(),
    retry: vi.fn<() => void>(),
  };
  render(<StoryVideoDownload video={video} />);
  expect(screen.getByRole("button", { name: "Download video" })).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Preparing download… 25%");
  expect(screen.queryByText(/can keep it/)).not.toBeInTheDocument();
});
