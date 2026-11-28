"use client";

import { useEffect } from "react";

import { useClientSession } from "@/hooks/use-client-session";
import { releaseForeignPush } from "@/lib/push";

/** Runs on every sign-in, so a session that ended without signing out never
 * leaves its pushes on the next account's browser. */
export function useReleaseForeignPush() {
  const userId = useClientSession()?.user.id;
  useEffect(() => {
    if (userId) void releaseForeignPush(userId).catch(() => {});
  }, [userId]);
}
