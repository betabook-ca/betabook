import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { GENERIC_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import { PHOTO_GONE_MESSAGE } from "@/lib/journal-photos";
import type { JournalEntry, UploadedJournalPhoto } from "@/lib/logbook-types";

import { JournalEntryFields, type JournalEntryFieldsProps } from "./journal-entry-fields";
import { useJournalPhotoUploads, type UploadJournalPhoto } from "./journal-photo-picker";

const climb = { id: 17, type: "boulder" as const, grade: 5, brokenOn: null };
const success: ActionResult = { ok: true, value: undefined };

beforeEach(() => {
  let next = 0;
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn<(source: Blob) => string>(() => `blob:preview-${(next += 1)}`),
      revokeObjectURL: vi.fn<(url: string) => void>(),
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function uploaded(
  id: number,
  uploadsLeft: number | null = null,
): ActionResult<UploadedJournalPhoto> {
  return {
    ok: true,
    value: { id, url: `https://photos.test/${id}.webp`, width: 1600, height: 1200, uploadsLeft },
  };
}

/** An upload that settles only when the test says so. */
function deferredUpload() {
  const pending: ((result: ActionResult<UploadedJournalPhoto>) => void)[] = [];
  const upload = vi.fn<UploadJournalPhoto>(() => new Promise((resolve) => pending.push(resolve)));
  return {
    upload,
    settle: (index: number, result: ActionResult<UploadedJournalPhoto>) => pending[index](result),
  };
}

function setup(props: Partial<JournalEntryFieldsProps> = {}) {
  const onSave = vi.fn<JournalEntryFieldsProps["onSave"]>().mockResolvedValue(success);
  const onDone = vi.fn<() => void>();
  const user = userEvent.setup();
  render(
    <JournalEntryFields
      today="2026-09-06"
      kind="session"
      climb={climb}
      companionFetcher={async () => []}
      onSave={onSave}
      onDone={onDone}
      preparePhoto={async (source) => new File([source], "prepared.webp", { type: "image/webp" })}
      {...props}
    />,
  );
  return { user, onSave, onDone };
}

function pick(count: number) {
  const files = Array.from(
    { length: count },
    (_, i) => new File(["x"], `p${i}.jpg`, { type: "image/jpeg" }),
  );
  fireEvent.change(screen.getByTestId("journal-photo-input"), { target: { files } });
}

/** A refused save shows its alert a moment before the form stops being
 * pending, and a disabled form ignores clicks. */
async function formIdle() {
  await waitFor(() => expect(screen.getByRole("button", { name: "Save entry" })).toBeEnabled());
}

function photoFields(form: FormData) {
  return Array.from(form.entries()).filter(([key]) => key === "photo" || key === "photosChanged");
}

it("adds one button to the form and nothing else until a photo is picked", () => {
  setup({ uploadPhoto: vi.fn<UploadJournalPhoto>() });
  expect(screen.getByRole("button", { name: "Add photos" })).toBeEnabled();
  expect(screen.queryByRole("list", { name: "Photos to save" })).not.toBeInTheDocument();
});

it("uploads on pick and saves the photos in the order they were picked", async () => {
  const upload = vi
    .fn<UploadJournalPhoto>()
    .mockResolvedValueOnce(uploaded(41))
    .mockResolvedValueOnce(uploaded(42));
  const { user, onSave, onDone } = setup({ uploadPhoto: upload });
  pick(2);
  expect(screen.getAllByRole("img", { name: /^Photo \d, uploading$/ })).toHaveLength(2);
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole("img", { name: "Photo 2" })).toBeInTheDocument());
  expect(upload.mock.calls[0][0].type).toBe("image/webp");

  await user.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(photoFields(onSave.mock.calls[0][0])).toEqual([
    ["photosChanged", "true"],
    ["photo", "41"],
    ["photo", "42"],
  ]);
});

it("waits for an upload still in progress, says so, then saves", async () => {
  const { upload, settle } = deferredUpload();
  const { user, onSave } = setup({ uploadPhoto: upload });
  pick(1);
  await waitFor(() => expect(upload).toHaveBeenCalledOnce());
  await user.click(screen.getByRole("button", { name: "Save entry" }));
  expect(screen.getByRole("button", { name: "Saving… (1 photo left)" })).toBeInTheDocument();
  expect(onSave).not.toHaveBeenCalled();

  settle(0, uploaded(7));
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(photoFields(onSave.mock.calls[0][0])).toEqual([
    ["photosChanged", "true"],
    ["photo", "7"],
  ]);
});

it("retries a dropped upload once without asking", async () => {
  const upload = vi
    .fn<UploadJournalPhoto>()
    .mockResolvedValueOnce({ ok: false, error: GENERIC_ERROR_MESSAGE })
    .mockResolvedValueOnce(uploaded(9));
  setup({ uploadPhoto: upload });
  pick(1);
  await waitFor(() => expect(screen.getByRole("img", { name: "Photo 1" })).toBeInTheDocument());
  expect(upload).toHaveBeenCalledTimes(2);
});

it("keeps a refused photo on its thumbnail and blocks Save until it is retried or removed", async () => {
  const refused = "You've added 30 photos this month — that's the monthly limit.";
  const upload = vi
    .fn<UploadJournalPhoto>()
    .mockResolvedValueOnce({ ok: false, error: refused })
    .mockResolvedValueOnce(uploaded(5));
  const { user, onSave } = setup({ uploadPhoto: upload });
  pick(1);
  const retry = await screen.findByRole("button", { name: `Retry Photo 1: ${refused}` });
  expect(upload).toHaveBeenCalledOnce();

  await user.click(screen.getByRole("button", { name: "Save entry" }));
  expect(screen.getByRole("alert")).toHaveTextContent(
    "1 photo didn't upload. Retry it or remove it.",
  );
  expect(onSave).not.toHaveBeenCalled();
  await formIdle();

  await user.click(retry);
  await waitFor(() => expect(screen.getByRole("img", { name: "Photo 1" })).toBeInTheDocument());
  await user.click(screen.getByRole("button", { name: "Remove Photo 1" }));
  await user.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(photoFields(onSave.mock.calls[0][0])).toEqual([["photosChanged", "true"]]);
});

it("uploads a photo again when a save finds it expired", async () => {
  const upload = vi
    .fn<UploadJournalPhoto>()
    .mockResolvedValueOnce(uploaded(21))
    .mockResolvedValueOnce(uploaded(22));
  const onSave = vi
    .fn<JournalEntryFieldsProps["onSave"]>()
    .mockResolvedValueOnce({ ok: false, error: PHOTO_GONE_MESSAGE })
    .mockResolvedValueOnce(success);
  const { user, onDone } = setup({ uploadPhoto: upload, onSave });
  pick(1);
  await waitFor(() => expect(screen.getByRole("img", { name: "Photo 1" })).toBeInTheDocument());

  await user.click(screen.getByRole("button", { name: "Save entry" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "A photo had expired and is uploading again. Save once it finishes.",
  );
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
  await formIdle();

  await user.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(photoFields(onSave.mock.calls[1][0])).toEqual([
    ["photosChanged", "true"],
    ["photo", "22"],
  ]);
});

it("cuts a selection down to the free slots and says so", async () => {
  let calls = 0;
  const upload = vi.fn<UploadJournalPhoto>(async () => uploaded((calls += 1)));
  setup({ uploadPhoto: upload });
  pick(6);
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
  expect(screen.getByText("Added 4 photos — that's the limit for one entry")).toBeInTheDocument();
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(4));
  expect(screen.getByRole("button", { name: "4 of 4 photos" })).toBeDisabled();
});

it("mentions the monthly allowance only once it is nearly spent", async () => {
  const upload = vi.fn<UploadJournalPhoto>().mockResolvedValue(uploaded(3, 2));
  setup({ uploadPhoto: upload });
  pick(1);
  expect(await screen.findByText("2 uploads left this month")).toBeInTheDocument();
});

it("offers no photos on an undated send", async () => {
  const { user } = setup({ uploadPhoto: vi.fn<UploadJournalPhoto>() });
  await user.click(screen.getByRole("radio", { name: "Redpoint" }));
  await user.click(screen.getByRole("checkbox", { name: "I don't know" }));
  expect(screen.getByRole("button", { name: "Add photos" })).toBeDisabled();
  expect(screen.getByText("Add a date to add photos")).toBeInTheDocument();
});

const saved: JournalEntry = {
  id: 1,
  climbId: 17,
  kind: "session",
  sent: false,
  entryDate: "2026-09-01",
  body: "Worked it",
  tags: [],
  companions: [],
  climbName: "Cedar Arete",
  climbType: "boulder",
  climbGrade: 5,
  climbBrokenOn: null,
  reportedGrade: null,
  videos: null,
  areaId: 3,
  areaName: "Pine Canyon",
  isAscent: false,
  isSendComment: false,
  photos: [
    { id: 11, url: "https://photos.test/11.webp", width: 1600, height: 1200 },
    { id: 12, url: "https://photos.test/12.webp", width: 1200, height: 1600 },
  ],
};

it("leaves an edited entry's photos alone unless they changed", async () => {
  const { user, onSave } = setup({
    existingEntry: saved,
    uploadPhoto: vi.fn<UploadJournalPhoto>(),
  });
  expect(screen.getAllByRole("listitem")).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(photoFields(onSave.mock.calls[0][0])).toEqual([]);
});

it("removes a saved photo only when the edit is saved", async () => {
  const { user, onSave } = setup({
    existingEntry: saved,
    uploadPhoto: vi.fn<UploadJournalPhoto>(),
  });
  await user.click(screen.getByRole("button", { name: "Remove Photo 1" }));
  expect(onSave).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(photoFields(onSave.mock.calls[0][0])).toEqual([
    ["photosChanged", "true"],
    ["photo", "12"],
  ]);
});

it("releases an already-waiting save when a photo is removed during preparation", async () => {
  const file = new File(["photo"], "photo.jpg");
  let finish!: (file: File) => void;
  const prepare = vi.fn<() => Promise<File>>(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const upload = vi.fn<UploadJournalPhoto>().mockResolvedValue(uploaded(25));
  const { result, unmount } = renderHook(() => useJournalPhotoUploads({ prepare, upload }));
  act(() => result.current.add([file, file]));
  await waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
  const saved = result.current.settleForSave();
  act(() => {
    for (const photo of result.current.items) result.current.remove(photo.key);
  });
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  await expect(saved).resolves.toEqual({ ok: true, changed: true, ids: [] });
  await act(async () => finish(file));
  expect(prepare).toHaveBeenCalledTimes(1);
  expect(upload).not.toHaveBeenCalled();
  unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
});

it("aborts a removed upload, waits for the retained photo, and never retries the removed one", async () => {
  const { upload, settle } = deferredUpload();
  const { user, onSave } = setup({ uploadPhoto: upload });
  pick(2);
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
  await user.click(screen.getByRole("button", { name: "Remove Photo 1" }));
  expect(upload.mock.calls[0][1].aborted).toBe(true);
  await user.click(screen.getByRole("button", { name: "Save entry" }));
  expect(onSave).not.toHaveBeenCalled();
  settle(1, uploaded(12));
  await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
  expect(photoFields(onSave.mock.calls[0][0])).toEqual([
    ["photosChanged", "true"],
    ["photo", "12"],
  ]);
  await act(async () => settle(0, { ok: false, error: GENERIC_ERROR_MESSAGE }));
  expect(upload).toHaveBeenCalledTimes(2);
});
