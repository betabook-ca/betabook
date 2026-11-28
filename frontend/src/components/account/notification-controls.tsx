"use client";

import { Switch } from "@heroui/react";
import { useState, useTransition, type ReactNode } from "react";

import { PushDeviceControl } from "@/components/account/push-device-control";
import { InlineAlert } from "@/components/ui/inline-alert";
import { SETTINGS_ROW_CLASS } from "@/components/ui/settings";
import type { components } from "@/spa/generated/api";
import { setNotificationPreferences } from "@/spa/lib/actions-client";

export type NotificationPreferences = components["schemas"]["NotificationPreferences"];

const SAVE_ERROR = "Couldn't save notification settings. Try again.";
const CHANNEL_CLASS = "w-16 text-center sm:w-20";

function ChannelSwitch({
  label,
  isSelected,
  isDisabled,
  onChange,
}: {
  label: string;
  isSelected: boolean;
  isDisabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Switch
      aria-label={label}
      isSelected={isSelected}
      isDisabled={isDisabled}
      onChange={onChange}
      className="mx-auto w-fit"
    >
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
      </Switch.Content>
    </Switch>
  );
}

function EventHeader({ title, description }: { title: string; description: ReactNode }) {
  return (
    <th scope="row" className="py-3 pe-4 text-start align-top font-normal">
      <span className="block text-sm font-medium">{title}</span>
      <span className="block text-sm text-pretty text-muted">{description}</span>
    </th>
  );
}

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
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="pb-1 text-start font-medium">
              <span className="sr-only">Notification</span>
            </th>
            <th scope="col" className={`pb-1 font-medium ${CHANNEL_CLASS}`}>
              Email
            </th>
            <th scope="col" className={`pb-1 font-medium ${CHANNEL_CLASS}`}>
              Push
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          <tr>
            <EventHeader
              title="Friend requests"
              description="When someone asks to be your friend."
            />
            <td className={`py-3 align-top ${CHANNEL_CLASS}`}>
              <ChannelSwitch
                label="Email me about friend requests"
                isSelected={preferences.friendRequestEmails}
                isDisabled={isPending}
                onChange={(value) => change("friendRequestEmails", value)}
              />
            </td>
            <td className={`py-3 align-top ${CHANNEL_CLASS}`}>
              <ChannelSwitch
                label="Push me about friend requests"
                isSelected={preferences.friendRequestPush}
                isDisabled={isPending}
                onChange={(value) => change("friendRequestPush", value)}
              />
            </td>
          </tr>
          <tr>
            <EventHeader
              title="Friends' sends"
              description="A badge on your Feed, and a push for new sends."
            />
            <td className={`py-3 align-top text-sm text-muted ${CHANNEL_CLASS}`}>
              <span aria-hidden>—</span>
              <span className="sr-only">No email</span>
            </td>
            <td className={`py-3 align-top ${CHANNEL_CLASS}`}>
              <ChannelSwitch
                label="Alert me when friends log sends"
                isSelected={preferences.friendSends}
                isDisabled={isPending}
                onChange={(value) => change("friendSends", value)}
              />
            </td>
          </tr>
        </tbody>
      </table>
      {pushPublicKey && (preferences.friendRequestPush || preferences.friendSends) && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="text-sm font-medium">This device</h3>
          <PushDeviceControl publicKey={pushPublicKey} />
        </div>
      )}
      {error && <InlineAlert>{error}</InlineAlert>}
    </div>
  );
}
