"use client";

import { Button, Switch } from "@heroui/react";
import { useState, useTransition, type ReactNode } from "react";

import { InlineAlert } from "@/components/ui/inline-alert";
import { SETTINGS_ROW_CLASS } from "@/components/ui/settings";
import { usePushDevice, type PushDeviceState } from "@/hooks/use-push-device";
import type { components } from "@/spa/generated/api";
import { setNotificationPreferences } from "@/spa/lib/actions-client";

export type NotificationPreferences = components["schemas"]["NotificationPreferences"];

type EmailPreference = "friendRequestEmails" | "companionTagEmails" | "changeRequestEmails";

const SAVE_ERROR = "Couldn't save notification settings. Try again.";
const CHANNEL_CLASS = "w-16 text-center sm:w-20";

function ChannelSwitch({
  label,
  id,
  isSelected,
  isDisabled,
  onChange,
}: {
  label: string;
  id?: string;
  isSelected: boolean;
  isDisabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Switch
      id={id}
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

function EventHeader({ title, description }: { title: string; description?: ReactNode }) {
  return (
    <th scope="row" className="py-3 pe-4 text-start align-top font-normal">
      <span className="block text-sm font-medium">{title}</span>
      {description && <span className="block text-sm text-pretty text-muted">{description}</span>}
    </th>
  );
}

const DEVICE_LIMITS: Partial<Record<PushDeviceState, string>> = {
  blocked: "Notifications are blocked for Betabook in this browser's settings.",
  install: "To get notifications on iPhone or iPad, add Betabook to your Home Screen first.",
  unsupported: "This browser can't show notifications.",
};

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
  isAdmin,
  pushPublicKey,
}: {
  initial: NotificationPreferences;
  isAdmin: boolean;
  pushPublicKey: string | null;
}) {
  const [preferences, setPreferences] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const device = usePushDevice(pushPublicKey);
  const hasPush = device.state !== "unconfigured";

  function changeEmail(key: EmailPreference, value: boolean) {
    const previous = preferences;
    const next = { ...preferences, [key]: value };
    setPreferences(next);
    setError(null);
    startTransition(async () => {
      try {
        const result = await setNotificationPreferences({ [key]: value });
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

  function emailSwitch(key: EmailPreference, label: string) {
    return (
      <td className={`py-3 align-top ${CHANNEL_CLASS}`}>
        <ChannelSwitch
          label={label}
          isSelected={preferences[key]}
          isDisabled={isPending}
          onChange={(value) => changeEmail(key, value)}
        />
      </td>
    );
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
    const isSelected = device.state === "on" && device.choices[key];
    return (
      <td className={`py-3 align-top ${CHANNEL_CLASS}`}>
        <ChannelSwitch
          label={label}
          isSelected={isSelected}
          isDisabled={isPending || device.state !== "on"}
          onChange={(value) => {
            setError(null);
            startTransition(async () => {
              try {
                setError(await device.updateChoices({ ...device.choices, [key]: value }));
              } catch {
                setError(SAVE_ERROR);
              }
            });
          }}
        />
      </td>
    );
  }

  const deviceLimit = DEVICE_LIMITS[device.state];

  return (
    <div className={`flex flex-col gap-3 ${SETTINGS_ROW_CLASS}`}>
      {deviceLimit && <p className="text-sm text-pretty text-muted">{deviceLimit}</p>}
      {device.state === "checkFailed" && (
        <InlineAlert
          action={
            <Button size="sm" variant="outline" onPress={device.retryCheck}>
              Try again
            </Button>
          }
        >
          Couldn’t check push notifications on this device.
        </InlineAlert>
      )}
      {device.state === "checking" && (
        <p className="text-sm text-muted">Checking push notifications…</p>
      )}
      {(device.state === "on" || device.state === "off") && (
        <div className="relative flex min-h-11 items-center justify-between gap-3 border-b border-border pb-3">
          <label
            className="cursor-pointer text-sm font-medium after:absolute after:inset-0"
            htmlFor="device-push-switch"
          >
            Enable push notifications on this device
          </label>

          <div className={`pointer-events-none shrink-0 ${CHANNEL_CLASS}`}>
            <ChannelSwitch
              id="device-push-switch"
              label="Enable push notifications on this device"
              isSelected={device.state === "on"}
              isDisabled={isPending}
              onChange={(enabled) => (enabled ? turnOnDevice() : turnOffDevice())}
            />
          </div>
        </div>
      )}
      <table className="w-full border-collapse">
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="pb-1 text-start font-medium">
              <span className="sr-only">Notification</span>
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
            <EventHeader title="Friend requests" />
            {emailSwitch("friendRequestEmails", "Email me about friend requests")}
            {hasPush && pushSwitch("friendRequestPush", "Push me about friend requests")}
          </tr>
          <tr>
            <EventHeader
              title="Tags"
              description="When a friend tags you in their journal or a trip. At most one email a day."
            />
            {emailSwitch("companionTagEmails", "Email me when friends tag me")}
            {hasPush && <NotApplicable label="No push" />}
          </tr>
          <tr>
            <EventHeader title="Friends' sends" description="When a friend logs a new send." />
            <NotApplicable label="No email" />
            {hasPush && pushSwitch("friendSendPush", "Push me when friends send")}
          </tr>
          {isAdmin && (
            <tr>
              <EventHeader
                title="Change requests"
                description="A daily email while requests are waiting for your review."
              />
              {emailSwitch("changeRequestEmails", "Email me about change requests")}
              {hasPush && <NotApplicable label="No push" />}
            </tr>
          )}
        </tbody>
      </table>
      {error && <InlineAlert>{error}</InlineAlert>}
    </div>
  );
}
