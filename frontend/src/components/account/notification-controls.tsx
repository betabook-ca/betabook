"use client";

import { Button, Switch } from "@heroui/react";
import { Check } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";

import { InlineAlert } from "@/components/ui/inline-alert";
import { SETTINGS_ROW_CLASS } from "@/components/ui/settings";
import { usePushDevice, type PushDeviceState } from "@/hooks/use-push-device";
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

const PUSH_SETTINGS = new Set<keyof NotificationPreferences>([
  "friendRequestPush",
  "friendSendPush",
]);

const DEVICE_LIMITS: Partial<Record<PushDeviceState, string>> = {
  blocked: "Notifications are blocked for Betabook in this browser's settings.",
  install: "To get notifications on iPhone or iPad, add Betabook to your Home Screen first.",
  unsupported: "This browser can't show notifications.",
};

function AlwaysBadged() {
  return (
    <td className={`py-3 align-top text-muted ${CHANNEL_CLASS}`}>
      <Check aria-hidden className="mx-auto size-4" />
      <span className="sr-only">Always badged in app</span>
    </td>
  );
}

function NotApplicable({ label }: { label: string }) {
  return (
    <td className={`py-3 align-top text-sm text-muted ${CHANNEL_CLASS}`}>
      <span aria-hidden>—</span>
      <span className="sr-only">{label}</span>
    </td>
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
  const device = usePushDevice(pushPublicKey);
  const hasPush = device.state !== "unconfigured";
  const pushOn = preferences.friendRequestPush || preferences.friendSendPush;
  const deviceCanPush = device.state === "off" || device.state === "on";

  function change(key: keyof NotificationPreferences, value: boolean) {
    const previous = preferences;
    const next = { ...preferences, [key]: value };
    const setUpDevice = value && PUSH_SETTINGS.has(key) && device.state === "off";
    setPreferences(next);
    setError(null);
    startTransition(async () => {
      try {
        if (setUpDevice) {
          const enabled = await device.enable();
          if (!enabled.ok) {
            setPreferences(previous);
            setError(enabled.error);
            return;
          }
        }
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

  function turnOnDevice() {
    setError(null);
    startTransition(async () => {
      const enabled = await device.enable();
      if (!enabled.ok) setError(enabled.error);
    });
  }

  function turnOffDevice() {
    setError(null);
    startTransition(async () => {
      setError(await device.disable());
    });
  }

  function pushSwitch(key: "friendRequestPush" | "friendSendPush", label: string) {
    const isSelected = preferences[key];
    return (
      <td className={`py-3 align-top ${CHANNEL_CLASS}`}>
        <ChannelSwitch
          label={label}
          isSelected={isSelected}
          isDisabled={isPending || (!isSelected && !deviceCanPush)}
          onChange={(value) => change(key, value)}
        />
      </td>
    );
  }

  const deviceLimit = DEVICE_LIMITS[device.state];

  return (
    <div className={`flex flex-col gap-3 ${SETTINGS_ROW_CLASS}`}>
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="pb-1 text-start font-medium">
              <span className="sr-only">Notification</span>
            </th>
            <th scope="col" className={`pb-1 font-medium ${CHANNEL_CLASS}`}>
              In app
            </th>
            <th scope="col" className={`pb-1 font-medium ${CHANNEL_CLASS}`}>
              Email
            </th>
            {hasPush && (
              <th scope="col" className={`pb-1 font-medium ${CHANNEL_CLASS}`}>
                Push
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          <tr>
            <EventHeader
              title="Friend requests"
              description="When someone asks to be your friend."
            />
            <AlwaysBadged />
            <td className={`py-3 align-top ${CHANNEL_CLASS}`}>
              <ChannelSwitch
                label="Email me about friend requests"
                isSelected={preferences.friendRequestEmails}
                isDisabled={isPending}
                onChange={(value) => change("friendRequestEmails", value)}
              />
            </td>
            {hasPush && pushSwitch("friendRequestPush", "Push me about friend requests")}
          </tr>
          <tr>
            <EventHeader title="Friends' sends" description="When a friend logs a new send." />
            <AlwaysBadged />
            <NotApplicable label="No email" />
            {hasPush && pushSwitch("friendSendPush", "Push me when friends send")}
          </tr>
        </tbody>
      </table>
      {deviceLimit && <p className="text-sm text-pretty text-muted">{deviceLimit}</p>}
      {pushOn && device.state === "off" && (
        <InlineAlert
          status="warning"
          title="Push isn't on for this device"
          action={
            <Button variant="primary" size="sm" isDisabled={isPending} onPress={turnOnDevice}>
              Turn on notifications here
            </Button>
          }
        >
          Turn it on to get these notifications on this device too.
        </InlineAlert>
      )}
      {pushOn && device.state === "on" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-pretty text-muted">Notifications are on for this device.</p>
          <Button variant="outline" size="sm" isDisabled={isPending} onPress={turnOffDevice}>
            Turn off for this device
          </Button>
        </div>
      )}
      {error && <InlineAlert>{error}</InlineAlert>}
    </div>
  );
}
