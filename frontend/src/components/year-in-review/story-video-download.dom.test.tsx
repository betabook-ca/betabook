import { act, render, screen, waitFor, within } from "@testing-library/react";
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
  // For the card image export in the open story.
  useNativeShare: vi.fn<typeof NativeShare.useNativeShare>(() => false),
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
const NAME = "betabook-2026-year-in-review.mp4";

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

  rerender(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  const download = await screen.findByRole("button", { name: "Download video" });
  // Nothing is made until it's asked for.
  expect(download).not.toHaveAccessibleDescription();
  expect(renderStoryVideo).not.toHaveBeenCalled();

  vi.mocked(canMakeStoryVideo).mockResolvedValue(false);
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  await act(async () => {});
  expect(screen.getAllByRole("button", { name: "Download video" })).toHaveLength(1);
});

it("makes the video on the first tap, greyed out until it's saved", async () => {
  const held = holdRender();
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  const download = await screen.findByRole("button", { name: "Download video" });

  await user.click(download);
  expect(renderStoryVideo).toHaveBeenCalledTimes(1);
  expect(download).toHaveAccessibleDescription("Preparing video");
  // Greyed out, but never aria-disabled: HeroUI then ignores the tap.
  expect(download).not.toHaveAttribute("aria-disabled");
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Preparing video… 40%");

  // Another tap while it's made changes nothing.
  await user.click(download);
  expect(renderStoryVideo).toHaveBeenCalledTimes(1);
  expect(saveStoryVideo).not.toHaveBeenCalled();

  await act(async () => held.finish(BLOB));
  await waitFor(() => expect(saveStoryVideo).toHaveBeenCalledTimes(1));
  expect(vi.mocked(saveStoryVideo).mock.calls[0][1]).toBe(NAME);
  // The tooltip still up from the first tap now names the action.
  expect(download).toHaveAccessibleDescription("Download");
});

it("saves the made video again without making it again", async () => {
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  const download = await screen.findByRole("button", { name: "Download video" });
  await user.click(download);
  await waitFor(() => expect(saveStoryVideo).toHaveBeenCalledTimes(1));

  await user.click(download);
  await user.click(download);
  expect(saveStoryVideo).toHaveBeenCalledTimes(3);
  const [first, ...rest] = vi.mocked(saveStoryVideo).mock.calls.map(([file]) => file);
  expect(rest.every((file) => file === first)).toBe(true);
  expect(renderStoryVideo).toHaveBeenCalledTimes(1);
});

it("on a phone, offers Share only, and shares the one video from every later tap", async () => {
  vi.mocked(canShareStoryVideo).mockReturnValue(true);
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  const share = await screen.findByRole("button", { name: "Share video" });
  expect(screen.queryByRole("button", { name: "Download video" })).not.toBeInTheDocument();
  expect(renderStoryVideo).not.toHaveBeenCalled();

  // Safari allows the sheet only during a tap, and the render outlasts the
  // first, so that tap makes the video and nothing else.
  await user.click(share);
  // Once made, the icon asks for the next tap, in its tooltip and for
  // screen readers.
  await waitFor(() =>
    expect(screen.getByRole("tooltip")).toHaveTextContent("Your video is ready. Tap to share it."),
  );
  expect(share).toHaveAccessibleDescription(/Your video is ready\. Tap to share it\./);
  expect(openShareSheet).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Download video" })).not.toBeInTheDocument();

  await user.click(share);
  await user.click(share);
  const calls = vi.mocked(openShareSheet).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[0][0].files?.map((file) => [file.name, file.type])).toEqual([[NAME, "video/mp4"]]);
  expect(calls[1][0].files?.[0]).toBe(calls[0][0].files?.[0]);
  expect(renderStoryVideo).toHaveBeenCalledTimes(1);
  expect(saveStoryVideo).not.toHaveBeenCalled();
  // Shared once, the icon goes back to its plain name.
  expect(share).not.toHaveAccessibleDescription(/ready/);
});

it("on a phone's closing card, says the video is ready until it's shared", async () => {
  vi.mocked(canShareStoryVideo).mockReturnValue(true);
  const held = holdRender();
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  await screen.findByRole("button", { name: "Share video" });
  await user.click(screen.getByRole("button", { name: "Play" }));
  await user.click(await screen.findByRole("button", { name: "Next card" }));
  const dialog = await screen.findByRole("dialog");
  const share = within(dialog).getByRole("button", { name: "Share video" });

  await user.click(share);
  const status = within(dialog).getByRole("status");
  expect(status).toHaveTextContent("Preparing video… 40%");

  await act(async () => held.finish(BLOB));
  // The progress gives way to what to do next, in the same place.
  await waitFor(() => expect(status).toHaveTextContent("Your video is ready. Tap Share video."));
  expect(openShareSheet).not.toHaveBeenCalled();

  await user.click(share);
  expect(openShareSheet).toHaveBeenCalledTimes(1);
  expect(status).toBeEmptyDOMElement();
});

it("makes the video again from a tap after it fails", async () => {
  const held = holdRender();
  const user = userEvent.setup();
  render(<YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />);
  const download = await screen.findByRole("button", { name: "Download video" });
  await user.click(download);
  await act(async () => held.fail());
  await waitFor(() =>
    expect(download).toHaveAccessibleDescription("Couldn't make the video. Try again."),
  );
  expect(saveStoryVideo).not.toHaveBeenCalled();

  vi.mocked(renderStoryVideo).mockResolvedValue(BLOB);
  await user.click(download);
  await waitFor(() => expect(saveStoryVideo).toHaveBeenCalledTimes(1));
  expect(renderStoryVideo).toHaveBeenCalledTimes(2);
  expect(download).toHaveAccessibleDescription("Download");
});

it("saves nothing when the video finishes after the page has closed", async () => {
  const held = holdRender();
  const user = userEvent.setup();
  const { unmount } = render(
    <YearReviewStoryPlayer slides={SLIDES} year={2026} whose="Your" canDownload />,
  );
  await user.click(await screen.findByRole("button", { name: "Download video" }));
  const [[{ signal }]] = vi.mocked(renderStoryVideo).mock.calls;

  unmount();
  expect(signal.aborted).toBe(true);
  // The render's last steps don't check the signal, so it can still finish.
  await act(async () => held.finish(BLOB));
  expect(saveStoryVideo).not.toHaveBeenCalled();
});

it("keeps the closing card's download to the button and its progress", () => {
  const video: StoryVideo = {
    supported: true,
    status: "preparing",
    progress: 0.25,
    shares: false,
    waiting: false,
    press: vi.fn<() => void>(),
  };
  render(<StoryVideoDownload video={video} />);
  expect(screen.getByRole("button", { name: "Download video" })).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent("Preparing video… 25%");
  expect(screen.queryByText(/can keep it/)).not.toBeInTheDocument();
});
