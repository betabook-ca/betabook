import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { setNotificationPreferences } from "@/spa/lib/actions-client";

import { NotificationControls } from "./notification-controls";

vi.mock("@/spa/lib/actions-client", () => ({
  setNotificationPreferences:
    vi.fn<
      (preferences: { friendRequestEmails: boolean; friendSends: boolean }) => Promise<unknown>
    >(),
}));

const save = vi.mocked(setNotificationPreferences);

afterEach(() => {
  save.mockReset();
});

const emails = () => screen.getByRole("switch", { name: "Email me about friend requests" });
const sends = () => screen.getByRole("switch", { name: "Alert me when friends log sends" });

it("saves both settings together when one switch changes", async () => {
  const user = userEvent.setup();
  save.mockResolvedValue({ ok: true, value: undefined });
  render(<NotificationControls initial={{ friendRequestEmails: true, friendSends: true }} />);
  expect(emails()).toBeChecked();
  expect(sends()).toBeChecked();

  await user.click(sends());

  expect(save).toHaveBeenCalledWith({ friendRequestEmails: true, friendSends: false });
  await waitFor(() => expect(sends()).toBeEnabled());
  expect(sends()).not.toBeChecked();

  await user.click(emails());
  expect(save).toHaveBeenLastCalledWith({ friendRequestEmails: false, friendSends: false });
});

it("reverts and shows the action's message when the save is refused", async () => {
  const user = userEvent.setup();
  save.mockResolvedValue({ ok: false, error: "Reload the page and try again." });
  render(<NotificationControls initial={{ friendRequestEmails: true, friendSends: true }} />);

  await user.click(emails());

  await waitFor(() => expect(emails()).toBeChecked());
  expect(screen.getByText("Reload the page and try again.")).toBeInTheDocument();
});

it("reverts with a generic message when the request fails", async () => {
  const user = userEvent.setup();
  save.mockRejectedValue(new Error("offline"));
  render(<NotificationControls initial={{ friendRequestEmails: false, friendSends: true }} />);

  await user.click(emails());

  await waitFor(() => expect(emails()).not.toBeChecked());
  expect(screen.getByText("Couldn't save notification settings. Try again.")).toBeInTheDocument();
});
