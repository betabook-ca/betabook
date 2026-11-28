"use client";

import { useTheme } from "@heroui/react";
import { RouterProvider } from "react-aria-components";

import { SendAlertsProvider } from "@/components/feed/send-alerts-provider";
import { FriendRequestsProvider } from "@/components/friends/friend-requests-provider";
import { useReleaseForeignPush } from "@/hooks/use-release-foreign-push";
import { useRouter } from "@/spa/lib/navigation";

export function Providers({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  // The theme-picker dropdown on the account page has its own `useTheme()`
  // call, but that hook is what actually applies the saved theme to <html> —
  // calling it here too keeps it mounted (and applied) on every page, not
  // just while the account page happens to be on screen.
  useTheme("system");
  useReleaseForeignPush();
  return (
    <RouterProvider navigate={router.push}>
      <FriendRequestsProvider>
        <SendAlertsProvider>{children}</SendAlertsProvider>
      </FriendRequestsProvider>
    </RouterProvider>
  );
}
