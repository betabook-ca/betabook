import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  claimPushSubscription,
  disablePush,
  enablePush,
  saveDeviceChoices,
  pushSupport,
  releaseForeignPush,
} from "@/lib/push";
import { savePushSubscription, setNotificationPreferences } from "@/spa/lib/actions-client";

vi.mock("@/spa/lib/actions-client", () => ({
  setNotificationPreferences: vi.fn<typeof setNotificationPreferences>(),
  savePushSubscription: vi.fn<() => Promise<unknown>>(),
  deletePushSubscription: vi.fn<() => Promise<unknown>>(),
}));

const stored = new Map<string, string>();
const localStorage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => {
    stored.set(key, value);
  },
  removeItem: (key: string) => {
    stored.delete(key);
  },
};

beforeEach(() => vi.stubGlobal("localStorage", localStorage));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  stored.clear();
});

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) CriOS/131.0";

it("supports browsers with a service worker, push manager and notifications", () => {
  vi.stubGlobal("navigator", { serviceWorker: {}, userAgent: "" });
  vi.stubGlobal("PushManager", {});
  vi.stubGlobal("Notification", {});
  expect(pushSupport()).toBe("supported");
});

it("asks iPhone browser tabs to add the site to the Home Screen", () => {
  vi.stubGlobal("navigator", { userAgent: IPHONE, platform: "iPhone", maxTouchPoints: 5 });
  expect(pushSupport()).toBe("install");
});

it("reports other browsers without push as unsupported", () => {
  vi.stubGlobal("navigator", { userAgent: "", platform: "MacIntel", maxTouchPoints: 5 });
  expect(pushSupport()).toBe("unsupported");
});

it.each([
  ["default", "Allow notifications when your browser asks to turn them on."],
  ["denied", null],
])("returns without subscribing on a %s permission", async (permission, error) => {
  const register = vi.fn<() => Promise<never>>();
  vi.stubGlobal("Notification", { requestPermission: async () => permission });
  vi.stubGlobal("navigator", { serviceWorker: { register } });
  expect(await enablePush("climber", "key")).toEqual({ ok: false, error });
  expect(register).not.toHaveBeenCalled();
});

const KEY = "BAEC";

function browserWith(subscription: { key: number[] } | null) {
  const unsubscribe = vi.fn<() => Promise<boolean>>(async () => true);
  const existing = subscription && {
    endpoint: "https://fcm.googleapis.com/fcm/send/device",
    options: { applicationServerKey: new Uint8Array(subscription.key).buffer },
    toJSON: () => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/device",
      keys: { p256dh: "p256dh", auth: "auth" },
    }),
    unsubscribe,
  };
  vi.stubGlobal("navigator", {
    userAgent: "",
    serviceWorker: {
      getRegistration: async () => ({ pushManager: { getSubscription: async () => existing } }),
    },
  });
  vi.stubGlobal("PushManager", {});
  vi.stubGlobal("Notification", {});
  return unsubscribe;
}

it("re-saves this browser's subscription for the account that turned it on", async () => {
  vi.mocked(savePushSubscription).mockResolvedValue({
    ok: true,
    value: { friendRequestPush: true, friendSendPush: false },
  });
  const unsubscribe = browserWith({ key: [4, 1, 2] });
  localStorage.setItem("betabook.push-owner", "climber");
  expect(await claimPushSubscription("climber", KEY)).toEqual({
    friendRequestPush: true,
    friendSendPush: false,
  });
  expect(savePushSubscription).toHaveBeenCalledOnce();
  expect(unsubscribe).not.toHaveBeenCalled();
});

it("drops a subscription made with an old VAPID key instead of re-saving it", async () => {
  const unsubscribe = browserWith({ key: [9, 9, 9] });
  localStorage.setItem("betabook.push-owner", "climber");
  expect(await claimPushSubscription("climber", KEY)).toBe(false);
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(savePushSubscription).not.toHaveBeenCalled();
});

it("unsubscribes a browser another account turned push on in", async () => {
  const unsubscribe = browserWith({ key: [4, 1, 2] });
  localStorage.setItem("betabook.push-owner", "previous");
  await releaseForeignPush("climber");
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(localStorage.getItem("betabook.push-owner")).toBeNull();
  expect(await claimPushSubscription("climber", KEY)).toBe(false);
});

it("keeps the signed-in account's own subscription", async () => {
  const unsubscribe = browserWith({ key: [4, 1, 2] });
  localStorage.setItem("betabook.push-owner", "climber");
  await releaseForeignPush("climber");
  expect(unsubscribe).not.toHaveBeenCalled();
});

it("restores this account's choices on a replacement endpoint after disabling push", async () => {
  browserWith({ key: [4, 1, 2] });
  localStorage.setItem("betabook.push-owner", "climber");
  const choices = { friendRequestPush: false, friendSendPush: true };
  vi.mocked(savePushSubscription).mockResolvedValue({ ok: true, value: choices });
  await claimPushSubscription("climber", KEY);
  await disablePush();
  const endpoint = "https://fcm.googleapis.com/fcm/send/replacement";
  const pushManager = {
    getSubscription: async () => null,
    subscribe: async () => ({
      toJSON: () => ({ endpoint, keys: { p256dh: "key", auth: "auth" } }),
    }),
  };
  vi.stubGlobal("navigator", {
    serviceWorker: {
      register: async () => ({ active: null }),
      ready: Promise.resolve({ pushManager }),
    },
  });
  vi.stubGlobal("Notification", { requestPermission: async () => "granted" });
  expect(await enablePush("climber", KEY)).toEqual({ ok: true, choices });
  expect(savePushSubscription).toHaveBeenLastCalledWith({
    endpoint,
    p256dh: "key",
    auth: "auth",
    choices,
  });
  await enablePush("another-climber", KEY);
  expect(savePushSubscription).toHaveBeenLastCalledWith({
    endpoint,
    p256dh: "key",
    auth: "auth",
    choices: { friendRequestPush: false, friendSendPush: false },
  });
});

it("keeps a successful device save when the browser cache is full", async () => {
  browserWith({ key: [4, 1, 2] });
  localStorage.setItem("betabook.push-owner", "climber");
  vi.mocked(setNotificationPreferences).mockResolvedValue({ ok: true, value: undefined });
  const cache = vi.spyOn(localStorage, "setItem").mockImplementationOnce(() => {
    throw new Error("Quota exceeded");
  });
  try {
    expect(
      await saveDeviceChoices("climber", { friendRequestPush: true, friendSendPush: false }),
    ).toBeNull();
  } finally {
    cache.mockRestore();
  }
});

it("reports an error when the server cannot confirm an existing subscription", async () => {
  browserWith({ key: [4, 1, 2] });
  localStorage.setItem("betabook.push-owner", "climber");
  vi.mocked(savePushSubscription).mockResolvedValue({ ok: false, error: "Offline" });
  await expect(claimPushSubscription("climber", KEY)).rejects.toThrow("Offline");
});

it("unsubscribes an unidentified device even when storage is unavailable", async () => {
  const unsubscribe = browserWith({ key: [4, 1, 2] });
  vi.stubGlobal("localStorage", {
    getItem() {
      throw new Error("Storage denied");
    },
    removeItem() {
      throw new Error("Storage denied");
    },
  });
  await releaseForeignPush("climber");
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it("declines opt-in when the browser cannot retain subscription ownership", async () => {
  const unsubscribe = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  const pushManager = {
    getSubscription: async () => null,
    subscribe: async () => ({
      unsubscribe,
      toJSON: () => ({
        endpoint: "https://example.test/push",
        keys: { p256dh: "key", auth: "auth" },
      }),
    }),
  };
  vi.stubGlobal("Notification", { requestPermission: async () => "granted" });
  vi.stubGlobal("navigator", {
    serviceWorker: {
      register: async () => ({ pushManager }),
      ready: Promise.resolve({ pushManager }),
    },
  });
  vi.stubGlobal("localStorage", {
    ...localStorage,
    setItem() {
      throw new Error("Storage full");
    },
  });
  expect(await enablePush("climber", KEY)).toEqual({
    ok: false,
    error: "Allow site storage to turn on notifications on this device.",
  });
  expect(unsubscribe).toHaveBeenCalledOnce();
  expect(savePushSubscription).not.toHaveBeenCalled();
});
