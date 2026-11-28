"use client";

import { useEffect, useState } from "react";

import { useClientSession } from "@/hooks/use-client-session";
import {
  claimPushSubscription,
  disablePush,
  enablePush,
  pushSupport,
  type PushSupport,
} from "@/lib/push";

export type PushDeviceState =
  | "checking"
  | "off"
  | "on"
  | "blocked"
  | "unconfigured"
  | Exclude<PushSupport, "supported">;

type PushEnableResult = { ok: true } | { ok: false; error: string | null };

function initialState(publicKey: string | null): PushDeviceState {
  if (!publicKey) return "unconfigured";
  if (typeof window === "undefined") return "checking";
  const support = pushSupport();
  if (support !== "supported") return support;
  return Notification.permission === "denied" ? "blocked" : "checking";
}

/** Whether this browser gets the signed-in account's pushes, and the calls
 * that change it. `enable` asks for permission before it awaits anything, so
 * call it straight from the tap: Safari only prompts during one. */
export function usePushDevice(publicKey: string | null) {
  const [state, setState] = useState<PushDeviceState>(() => initialState(publicKey));
  const userId = useClientSession()?.user.id;

  useEffect(() => {
    if (state !== "checking" || !userId || !publicKey) return;
    let active = true;
    async function check(owner: string, key: string) {
      const claimed = await claimPushSubscription(owner, key).catch(() => false);
      if (active) setState(claimed ? "on" : "off");
    }
    void check(userId, publicKey);
    return () => {
      active = false;
    };
  }, [state, userId, publicKey]);

  async function enable(): Promise<PushEnableResult> {
    if (!userId || !publicKey) return { ok: false, error: "Reload the page and try again." };
    try {
      const result = await enablePush(userId, publicKey);
      if (result.ok) setState("on");
      else if (result.error === null) setState("blocked");
      return result;
    } catch {
      return { ok: false, error: "Couldn't turn on notifications. Try again." };
    }
  }

  async function disable(): Promise<string | null> {
    try {
      await disablePush();
      setState("off");
      return null;
    } catch {
      return "Couldn't turn off notifications. Try again.";
    }
  }

  return { state, enable, disable };
}
