import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { claimPushSubscription, disablePush, enablePush, pushSupport } from "@/lib/push";
import { setNotificationPreferences } from "@/spa/lib/actions-client";

import { NotificationControls, type NotificationPreferences } from "./notification-controls";

vi.mock("@/spa/lib/actions-client", () => ({
  setNotificationPreferences: vi.fn<(preferences: NotificationPreferences) => Promise<unknown>>(),
}));
vi.mock("@/lib/push", () => ({
  pushSupport: vi.fn<() => string>(),
  claimPushSubscription: vi.fn<(userId: string, key: string) => Promise<boolean>>(),
  enablePush: vi.fn<(userId: string, key: string) => Promise<unknown>>(),
  disablePush: vi.fn<() => Promise<void>>(),
}));
vi.mock("@/hooks/use-client-session", () => ({
  useClientSession: () => ({ user: { id: "climber" } }),
}));

const save = vi.mocked(setNotificationPreferences);
const support = vi.mocked(pushSupport);
const claim = vi.mocked(claimPushSubscription);
const enable = vi.mocked(enablePush);
const disable = vi.mocked(disablePush);

const emails = () => screen.getByRole("switch", { name: "Email me about friend requests" });
const requestPush = () => screen.getByRole("switch", { name: "Push me about friend requests" });
const sendPush = () => screen.getByRole("switch", { name: "Push me when friends send" });

const DEFAULTS: NotificationPreferences = {
  friendRequestEmails: true,
  friendRequestPush: false,
  friendSendPush: false,
};

function renderControls(initial = DEFAULTS, pushPublicKey: string | null = "server-key") {
  return render(<NotificationControls initial={initial} pushPublicKey={pushPublicKey} />);
}

beforeEach(() => {
  vi.stubGlobal("Notification", { permission: "default" });
  support.mockReturnValue("supported");
  claim.mockResolvedValue(false);
  save.mockResolvedValue({ ok: true, value: undefined });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("sets up this device when a Push switch is turned on, asking permission first", async () => {
  const user = userEvent.setup();
  enable.mockResolvedValue({ ok: true });
  renderControls();
  await waitFor(() => expect(sendPush()).toBeEnabled());

  await user.click(sendPush());

  expect(enable).toHaveBeenCalledWith("climber", "server-key");
  await waitFor(() => expect(save).toHaveBeenCalledWith({ ...DEFAULTS, friendSendPush: true }));
  expect(enable.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
  expect(await screen.findByText("Notifications are on for this device.")).toBeInTheDocument();
  expect(sendPush()).toBeChecked();
});

it("leaves the switch off and explains when the browser refuses permission", async () => {
  const user = userEvent.setup();
  enable.mockResolvedValue({ ok: false, error: null });
  renderControls();
  await waitFor(() => expect(requestPush()).toBeEnabled());

  await user.click(requestPush());

  expect(await screen.findByText(/blocked for Betabook/)).toBeInTheDocument();
  expect(requestPush()).not.toBeChecked();
  expect(requestPush()).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
});

it("shows the push error and leaves the switch off when setup fails", async () => {
  const user = userEvent.setup();
  enable.mockResolvedValue({ ok: false, error: "This browser's notifications aren't supported." });
  renderControls();
  await waitFor(() => expect(requestPush()).toBeEnabled());

  await user.click(requestPush());

  expect(
    await screen.findByText("This browser's notifications aren't supported."),
  ).toBeInTheDocument();
  expect(requestPush()).not.toBeChecked();
  expect(save).not.toHaveBeenCalled();
});

it("warns when push is on for the account but not on this device", async () => {
  const user = userEvent.setup();
  enable.mockResolvedValue({ ok: true });
  renderControls({ ...DEFAULTS, friendSendPush: true });

  await user.click(await screen.findByRole("button", { name: "Turn on notifications here" }));

  expect(enable).toHaveBeenCalledWith("climber", "server-key");
  expect(await screen.findByText("Notifications are on for this device.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Turn on notifications here" })).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it("saves without asking again on a device that already has push", async () => {
  const user = userEvent.setup();
  claim.mockResolvedValue(true);
  renderControls({ ...DEFAULTS, friendSendPush: true });
  expect(await screen.findByText("Notifications are on for this device.")).toBeInTheDocument();

  await user.click(requestPush());

  expect(enable).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledWith({ ...DEFAULTS, friendRequestPush: true, friendSendPush: true });
});

it("turns push off for this device alone", async () => {
  const user = userEvent.setup();
  claim.mockResolvedValue(true);
  disable.mockResolvedValue();
  renderControls({ ...DEFAULTS, friendSendPush: true });

  await user.click(await screen.findByRole("button", { name: "Turn off for this device" }));

  expect(disable).toHaveBeenCalled();
  expect(
    await screen.findByRole("button", { name: "Turn on notifications here" }),
  ).toBeInTheDocument();
  expect(sendPush()).toBeChecked();
  expect(save).not.toHaveBeenCalled();
});

it("tells iPhone and iPad tabs to add Betabook to the Home Screen before push", () => {
  support.mockReturnValue("install");
  renderControls();
  expect(screen.getByText(/add Betabook to your Home Screen/)).toBeInTheDocument();
  expect(requestPush()).toBeDisabled();
  expect(sendPush()).toBeDisabled();
});

it("hides the Push column where push isn't configured", () => {
  renderControls(DEFAULTS, null);
  expect(screen.queryByRole("switch", { name: /Push me/ })).toBeNull();
  expect(emails()).toBeChecked();
  expect(claim).not.toHaveBeenCalled();
});

it("lists only the email and push channels, since in-app badges have no setting", () => {
  renderControls();
  expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
    "Notification",
    "Email",
    "Push",
  ]);
  expect(
    screen.getAllByRole("switch").map((control) => control.getAttribute("aria-label")),
  ).toEqual([
    "Email me about friend requests",
    "Push me about friend requests",
    "Push me when friends send",
  ]);
});

it("saves every setting together when one switch changes", async () => {
  const user = userEvent.setup();
  renderControls({ ...DEFAULTS, friendSendPush: true }, null);

  await user.click(emails());

  expect(save).toHaveBeenCalledWith({
    friendRequestEmails: false,
    friendRequestPush: false,
    friendSendPush: true,
  });
  await waitFor(() => expect(emails()).toBeEnabled());
  expect(emails()).not.toBeChecked();
});

it("reverts and shows the action's message when the save is refused", async () => {
  const user = userEvent.setup();
  save.mockResolvedValue({ ok: false, error: "Reload the page and try again." });
  renderControls(DEFAULTS, null);

  await user.click(emails());

  await waitFor(() => expect(emails()).toBeChecked());
  expect(screen.getByText("Reload the page and try again.")).toBeInTheDocument();
});

it("reverts with a generic message when the request fails", async () => {
  const user = userEvent.setup();
  save.mockRejectedValue(new Error("offline"));
  renderControls({ ...DEFAULTS, friendRequestEmails: false }, null);

  await user.click(emails());

  await waitFor(() => expect(emails()).not.toBeChecked());
  expect(screen.getByText("Couldn't save notification settings. Try again.")).toBeInTheDocument();
});
