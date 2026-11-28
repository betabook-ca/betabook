import { detectMobilePlatform } from "@/lib/mobile-detection";
import { deletePushSubscription, savePushSubscription } from "@/spa/lib/actions-client";

export type PushSupport = "supported" | "install" | "unsupported";

/** The account that turned push on in this browser. */
const OWNER_KEY = "betabook.push-owner";

/** iOS and iPadOS offer web push only to a site added to the Home Screen. */
export function pushSupport(): PushSupport {
  if ("serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis)
    return "supported";
  return detectMobilePlatform() === "ios" ? "install" : "unsupported";
}

function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replaceAll("-", "+").replaceAll("_", "/");
  const raw = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function usesKey(subscription: PushSubscription, key: Uint8Array<ArrayBuffer>) {
  const current = subscription.options.applicationServerKey;
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((byte, index) => byte === key[index]);
}

async function currentPushSubscription(): Promise<PushSubscription | null> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  return (await existing?.pushManager.getSubscription()) ?? null;
}

function savable(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  return endpoint && keys?.p256dh && keys.auth
    ? { endpoint, p256dh: keys.p256dh, auth: keys.auth }
    : null;
}

async function forgetLocally(subscription: PushSubscription) {
  localStorage.removeItem(OWNER_KEY);
  await subscription.unsubscribe();
}

/** Unsubscribes a browser that another account turned push on in, so the
 * signed-in climber never sees someone else's alerts. The push service then
 * rejects the old endpoint, and the server drops it. */
export async function releaseForeignPush(userId: string): Promise<void> {
  if (pushSupport() !== "supported") return;
  const subscription = await currentPushSubscription();
  if (subscription && localStorage.getItem(OWNER_KEY) !== userId) {
    await forgetLocally(subscription);
  }
}

/** Saves this browser's subscription for its own account again. False when
 * there is none, or when it was made with an old VAPID key and is dropped. */
export async function claimPushSubscription(userId: string, publicKey: string): Promise<boolean> {
  const subscription = await currentPushSubscription();
  if (!subscription) return false;
  if (
    localStorage.getItem(OWNER_KEY) !== userId ||
    !usesKey(subscription, applicationServerKey(publicKey))
  ) {
    await forgetLocally(subscription);
    return false;
  }
  const keys = savable(subscription);
  return keys ? (await savePushSubscription(keys)).ok : false;
}

/** A null error means permission was denied. */
export async function enablePush(
  userId: string,
  publicKey: string,
): Promise<{ ok: true } | { ok: false; error: string | null }> {
  const permission = await Notification.requestPermission();
  if (permission === "denied") return { ok: false, error: null };
  if (permission !== "granted") {
    return { ok: false, error: "Allow notifications when your browser asks to turn them on." };
  }
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  const key = applicationServerKey(publicKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing && !usesKey(existing, key)) await existing.unsubscribe();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  const keys = savable(subscription);
  if (!keys) {
    await subscription.unsubscribe();
    return { ok: false, error: "This browser's notifications aren't supported." };
  }
  const result = await savePushSubscription(keys);
  if (!result.ok) {
    await subscription.unsubscribe();
    return { ok: false, error: result.error };
  }
  localStorage.setItem(OWNER_KEY, userId);
  return { ok: true };
}

export async function disablePush(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const subscription = await currentPushSubscription();
  if (!subscription) return;
  try {
    await deletePushSubscription(subscription.endpoint);
  } finally {
    await forgetLocally(subscription);
  }
}
