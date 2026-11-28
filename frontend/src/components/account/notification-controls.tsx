"use client";

import { useState, useTransition } from "react";

import { PushDeviceControl } from "@/components/account/push-device-control";
import { InlineAlert } from "@/components/ui/inline-alert";
import { SETTINGS_ROW_CLASS, SettingsSwitch } from "@/components/ui/settings";
import type { components } from "@/spa/generated/api";
import { setNotificationPreferences } from "@/spa/lib/actions-client";

export type NotificationPreferences = components["schemas"]["NotificationPreferences"];

const SAVE_ERROR = "Couldn't save notification settings. Try again.";

export function NotificationControls({
  initial,
  pushPublicKey,
}: {
  initial: NotificationPreferences;
  pushPublicKey: string | null;
}) {
  const [preferences, setPreferences] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function change(key: keyof NotificationPreferences, value: boolean) {
    const previous = preferences;
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    setError(null);
    startTransition(async () => {
      try {
        const result = await setNotificationPreferences(next);
        if (!result.ok) {
          setPreferences(previous);
          setError(result.error);
        }
      } catch {
        setPreferences(previous);
        setError(SAVE_ERROR);
      }
    });
  }

  return (
    <div className={`flex flex-col gap-3 ${SETTINGS_ROW_CLASS}`}>
      <SettingsSwitch
        label="Email me about friend requests"
        description="When someone asks to be your friend."
        isSelected={preferences.friendRequestEmails}
        isDisabled={isPending}
        onChange={(value) => change("friendRequestEmails", value)}
      />
      <SettingsSwitch
        label="Alert me when friends log sends"
        description="A badge on your Feed, and a push on devices you turn on below."
        isSelected={preferences.friendSends}
        isDisabled={isPending}
        onChange={(value) => change("friendSends", value)}
      />
      {preferences.friendSends && pushPublicKey && <PushDeviceControl publicKey={pushPublicKey} />}
      {error && <InlineAlert>{error}</InlineAlert>}
    </div>
  );
}
