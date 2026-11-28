"use client";

import { Disclosure, Label, ListBox, Select } from "@heroui/react";

import { FieldFeedback } from "@/components/ui/field-support";
import { InlineAlert } from "@/components/ui/inline-alert";
import { SETTINGS_ROW_CLASS, SETTINGS_ROWS_CLASS, SettingsSwitch } from "@/components/ui/settings";
import {
  SEND_COMMENT_AUDIENCES,
  SHARING_AUDIENCES,
  type SendCommentAudience,
  type SharingAudience,
} from "@/lib/privacy";

/** Controlled fields shared by Account and the local tutorial example. */
export function PrivacyFields({
  isPrivate,
  journalVisibility,
  sendCommentVisibility,
  tripVisibility,
  climbListVisibility,
  onProfileChange,
  onJournalChange,
  onSendCommentChange,
  onTripsChange,
  onListsChange,
  isPending = false,
  profileError,
  journalError,
  sendCommentError,
  tripsError,
  listsError,
}: {
  isPrivate: boolean;
  journalVisibility: SharingAudience;
  sendCommentVisibility: SendCommentAudience;
  tripVisibility: SharingAudience;
  /** Omit, with `onListsChange`, to leave the Lists row out. */
  climbListVisibility?: SharingAudience;
  onProfileChange: (value: boolean) => void;
  onJournalChange: (value: SharingAudience) => void;
  onSendCommentChange: (value: SendCommentAudience) => void;
  onTripsChange: (value: SharingAudience) => void;
  onListsChange?: (value: SharingAudience) => void;
  isPending?: boolean;
  profileError?: string | null;
  journalError?: string | null;
  sendCommentError?: string | null;
  tripsError?: string | null;
  listsError?: string | null;
}) {
  return (
    <div className={SETTINGS_ROWS_CLASS}>
      <div className={`flex flex-col gap-3 ${SETTINGS_ROW_CLASS}`}>
        <SettingsSwitch
          label="Private profile"
          description={
            isPrivate
              ? "Only you can see your profile and climbing history. Your audience choices are kept for when you turn this off."
              : "Signed-in members can see your profile and sends."
          }
          isSelected={isPrivate}
          isDisabled={isPending}
          onChange={onProfileChange}
        />
        {profileError && <InlineAlert>{profileError}</InlineAlert>}
      </div>
      <AudienceField
        label="Send commentary"
        description="Notes on your sends"
        options={SEND_COMMENT_AUDIENCES}
        value={isPrivate ? "private" : sendCommentVisibility}
        onChange={onSendCommentChange}
        disabled={isPrivate || isPending}
        error={sendCommentError}
      />
      <AudienceField
        label="Journal and goals"
        description="Sessions, repeats, training and finished goals"
        options={SHARING_AUDIENCES}
        value={isPrivate ? "private" : journalVisibility}
        onChange={onJournalChange}
        disabled={isPrivate || isPending}
        error={journalError}
      />
      <AudienceField
        label="Trips"
        description="Your Trips tab and every trip page"
        options={SHARING_AUDIENCES}
        value={isPrivate ? "private" : tripVisibility}
        onChange={onTripsChange}
        disabled={isPrivate || isPending}
        error={tripsError}
      />
      {climbListVisibility && onListsChange && (
        <AudienceField
          label="Lists"
          description="Your Lists tab and every list page"
          options={SHARING_AUDIENCES}
          value={isPrivate ? "private" : climbListVisibility}
          onChange={onListsChange}
          disabled={isPrivate || isPending}
          error={listsError}
        />
      )}
    </div>
  );
}

function AudienceField<T extends string>({
  label,
  description,
  options,
  value,
  onChange,
  disabled,
  error,
}: {
  label: string;
  description: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled: boolean;
  error?: string | null;
}) {
  return (
    <Select
      aria-label={`${label} audience`}
      selectedKey={value}
      isDisabled={disabled}
      isInvalid={Boolean(error)}
      onSelectionChange={(key) => {
        const audience = options.find((option) => option.value === key);
        if (audience) onChange(audience.value);
      }}
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-0.5 ${SETTINGS_ROW_CLASS}`}
    >
      <Label className="col-start-1 row-start-1">{label}</Label>
      <Select.Trigger className="col-start-2 row-span-2 row-start-1 w-32">
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {options.map(({ value, label }) => (
            <ListBox.Item key={value} id={value} textValue={label}>
              {label}
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
      <div className="col-start-1 row-start-2">
        <FieldFeedback helper={description} error={error} className="text-sm text-pretty" />
      </div>
    </Select>
  );
}

export function PrivacyDetails({ defaultExpanded = false }: { defaultExpanded?: boolean }) {
  return (
    <Disclosure defaultExpanded={defaultExpanded} className="py-2">
      <Disclosure.Heading level={3} className="contents">
        <Disclosure.Trigger className="flex min-h-11 w-full items-center gap-2 text-sm font-medium">
          Who can see what
          <Disclosure.Indicator className="size-4" />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body style={{ padding: 0 }}>
          <ul className="flex list-disc flex-col gap-2 ps-4 pt-1 pb-3 text-sm text-muted">
            <li>
              Members are climbers who’ve signed in. If you choose Everyone for send commentary,
              anyone can see your name and notes on climb pages.
            </li>
            <li>
              Friends who can see a trip can read its notes. People who can see your journal can
              also see who you tagged in an entry.
            </li>
            <li>
              Anyone with the link can see what you shared. If you make your profile private, those
              links stop working.
            </li>
          </ul>
        </Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}
