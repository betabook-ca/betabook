"use client";

import { createContext, useContext, type ReactNode } from "react";

import { useLiveCount } from "@/hooks/use-live-count";
import { createCountStore, type CountStore } from "@/lib/count-store";

const SendAlertsContext = createContext<{
  userId: string | null;
  count: number | null;
  refresh: CountStore["refresh"];
}>({ userId: null, count: null, refresh: async () => {} });

export function SendAlertsProvider({ children }: { children: ReactNode }) {
  const value = useLiveCount(() => createCountStore("/api/notifications"));
  return <SendAlertsContext value={value}>{children}</SendAlertsContext>;
}

export function useSendAlerts() {
  return useContext(SendAlertsContext);
}

/** Unread friend send days for the signed-in climber; 0 until known. */
export function useSendAlertCount() {
  return useContext(SendAlertsContext).count ?? 0;
}
