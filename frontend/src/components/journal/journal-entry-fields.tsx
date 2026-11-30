"use client";

import { Button, Label, TextArea, TextField } from "@heroui/react";
import { useState, useTransition } from "react";

import { RatingField } from "@/components/climbing/rating-field";
import { CompanionPicker } from "@/components/journal/companion-picker";
import { JournalEntryDateFields } from "@/components/journal/journal-entry-date-fields";
import {
  appendPhotoFields,
  JournalPhotoPicker,
  saveLabel,
  useJournalPhotoUploads,
  type UploadJournalPhoto,
} from "@/components/journal/journal-photo-picker";
import { TagInput } from "@/components/journal/tag-input";
import {
  appendVideoFields,
  GradeFeelField,
  SendStylePicker,
  SendVideosField,
  SuggestedGradeField,
  type SendStyleChoice,
} from "@/components/sends/send-fields";
import { AppLink } from "@/components/ui/app-link";
import { cardClass } from "@/components/ui/card";
import { DetailsDisclosure } from "@/components/ui/details-disclosure";
import { FieldHeader } from "@/components/ui/field-support";
import { HelpTooltip } from "@/components/ui/help-tooltip";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useReportPending } from "@/hooks/use-report-pending";
import type { LookupFetcher } from "@/hooks/use-search-lookup";
import { GENERIC_ERROR_MESSAGE, type ActionResult } from "@/lib/action-result";
import type { JournalKind } from "@/lib/journal";
import type { CompanionOption } from "@/lib/journal-companions";
import type { PrepareJournalPhoto } from "@/lib/journal-photo-canvas";
import { MAX_LOG_NOTE_LENGTH } from "@/lib/log-note";
import type { JournalEntry, SendableClimb } from "@/lib/logbook-types";
import { sendVideoLinksError } from "@/lib/send-video";
import type { AscentStyle, GradeFeel } from "@/lib/sends";

export type JournalEntryFieldsProps = {
  today: string;
  onSave: (formData: FormData, undated: boolean) => Promise<ActionResult>;
  companionFetcher?: LookupFetcher<CompanionOption>;
  kind: JournalKind;
  /** The climb a session is about: what the send style, date and grade
   * fields need of it, and nothing the form doesn't read. */
  climb?: Pick<SendableClimb, "id" | "type" | "grade" | "brokenOn"> | null;
  hasPriorSend?: boolean;
  existingEntry?: JournalEntry;
  onDone?: () => void;
  onPendingChange?: (pending: boolean) => void;
  /** What the previous climb's Save and add another carried over: a new entry
   * starts on its date, with its friends and tags, and Add details open when
   * there are any. */
  carried?: CarriedEntry;
  /** Save and add another: saves this new outdoor session as Save does, then
   * hands over what the next climb starts with instead of finishing. Offered
   * only when given. */
  onSaveAndAddAnother?: (carried: CarriedEntry) => void;
  /** Stand-ins for the browser's image APIs and the upload, in tests. */
  preparePhoto?: PrepareJournalPhoto;
  uploadPhoto?: UploadJournalPhoto;
};

/** What one climb passes to the next through Save and add another. */
export type CarriedEntry = {
  entryDate: string;
  companions: CompanionOption[];
  tags: string[];
};

// oxlint-disable-next-line complexity
export function JournalEntryFields({
  today,
  onSave,
  companionFetcher,
  kind,
  climb,
  hasPriorSend = false,
  existingEntry,
  onDone,
  onPendingChange,
  carried,
  onSaveAndAddAnother,
  preparePhoto,
  uploadPhoto,
}: JournalEntryFieldsProps) {
  const [entryDate, setEntryDate] = useState(
    existingEntry?.entryDate ?? carried?.entryDate ?? today,
  );
  const [choice, setChoice] = useState<SendStyleChoice>("session");
  const [body, setBody] = useState(existingEntry?.body ?? "");
  const [companions, setCompanions] = useState<CompanionOption[]>(
    existingEntry?.companions ?? carried?.companions ?? [],
  );
  const [companionsChanged, setCompanionsChanged] = useState(false);
  const [tags, setTags] = useState<string[]>(existingEntry?.tags ?? carried?.tags ?? []);

  const [rating, setRating] = useState<number | null>(null);
  const [suggestedGrade, setSuggestedGrade] = useState(String(climb?.grade ?? ""));
  const [gradeFeel, setGradeFeel] = useState<GradeFeel>("solid");
  const [videos, setVideos] = useState<string[]>([]);
  const [videoChecked, setVideoChecked] = useState(false);

  // Open when the section already holds something to review, whether an
  // edited entry's or what the previous climb carried over; otherwise the
  // quick path stays date → sent → notes → save.
  const [detailsExpanded, setDetailsExpanded] = useState(companions.length > 0 || tags.length > 0);

  const photos = useJournalPhotoUploads({
    initial: existingEntry?.photos,
    prepare: preparePhoto,
    upload: uploadPhoto,
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useReportPending(pending, onPendingChange);

  const sent = existingEntry ? existingEntry.sent : choice !== "session";
  const ascentStyle: AscentStyle =
    choice === "session" || choice === "repeat" ? "redpoint" : choice;
  const isAscent = !existingEntry && sent && climb != null && !hasPriorSend;
  const isUndatedSend = isAscent && entryDate === "";
  const canAddAnother = onSaveAndAddAnother !== undefined && climb != null && !existingEntry;

  /** Saves the entry; with `addAnother`, hands what the next climb starts
   * with to Save and add another instead of finishing. An undated send has no
   * date to pass on, so the next climb starts today. */
  function save(addAnother: boolean) {
    if (pending) return;
    setError(null);
    if (entryDate === "" && !isUndatedSend) {
      setError("Add a date to save this entry.");
      return;
    }
    if (isUndatedSend && companions.length > 0) {
      setError("Add a date to keep tagged friends.");
      setDetailsExpanded(true);
      return;
    }
    // The field, opened if need be, shows the reason; the alert would repeat it.
    if (isAscent && sendVideoLinksError(videos)) {
      setVideoChecked(true);
      setDetailsExpanded(true);
      return;
    }
    if (isUndatedSend && photos.items.length > 0) {
      setError("Add a date to keep photos.");
      return;
    }

    const formData = entryFormData();
    startTransition(async () => {
      try {
        const photoFields = isUndatedSend ? null : await photos.settleForSave();
        if (photoFields && !photoFields.ok) {
          setError(photoFields.error);
        } else {
          if (photoFields) appendPhotoFields(formData, photoFields);
          const result = await onSave(formData, isUndatedSend);
          if (!result.ok) {
            setError(photos.recoverFromSave(result.error));
          } else if (addAnother && onSaveAndAddAnother) {
            onSaveAndAddAnother({ entryDate: entryDate || today, companions, tags });
          } else {
            onDone?.();
          }
        }
      } catch {
        setError(GENERIC_ERROR_MESSAGE);
      }
    });
  }

  function entryFormData() {
    const formData = new FormData();
    formData.set("kind", kind);
    formData.set("entryDate", entryDate);
    formData.set("body", body);
    if (climb) formData.set("climbId", String(climb.id));
    if (sent) formData.set("sent", "true");
    if (!isUndatedSend) {
      for (const tag of tags) formData.append("tag", tag);
    }

    if (!existingEntry || companionsChanged) {
      formData.set("companionsChanged", "true");
      for (const friend of companions) formData.append("companion", friend.id);
    }

    if (isAscent) {
      if (!isUndatedSend) formData.set("loggedDay", today);
      formData.set("ascentStyle", ascentStyle);
      formData.set("rating", rating == null ? "" : String(rating));
      formData.set("suggestedGrade", suggestedGrade);
      formData.set("gradeFeel", gradeFeel);
      appendVideoFields(formData, videos);
    }
    if (isUndatedSend) {
      formData.set("dateSent", "");
      formData.set("comment", body);
    }
    return formData;
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    save(false);
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <fieldset disabled={pending} className="contents">
        {climb && !existingEntry && (
          <SendStylePicker
            climbType={climb.type}
            value={choice}
            onChange={setChoice}
            hasPriorSend={hasPriorSend}
          />
        )}

        <JournalEntryDateFields
          hasClimb={climb != null}
          hasPriorSend={hasPriorSend}
          existingEntry={existingEntry}
          today={today}
          brokenOn={climb?.brokenOn ?? null}
          entryDate={entryDate}
          sent={sent}
          disabled={pending}
          onDateChange={setEntryDate}
        />

        {isAscent && climb && (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <RatingField value={rating} onValueChange={setRating} />
              <SuggestedGradeField
                climbType={climb.type}
                value={suggestedGrade}
                onChange={setSuggestedGrade}
              />
            </div>
            <GradeFeelField value={gradeFeel} onChange={setGradeFeel} />
          </div>
        )}

        <TextField className="w-full min-w-0" value={body} onChange={setBody}>
          <FieldHeader
            usage={{ used: body.length, limit: MAX_LOG_NOTE_LENGTH, unit: "characters" }}
          >
            <Label>Notes</Label>
            {(isAscent || existingEntry?.isSendComment) && (
              <HelpTooltip label="About Send commentary">
                Uses your Send commentary audience wherever this note appears.
              </HelpTooltip>
            )}
          </FieldHeader>
          <TextArea
            maxLength={MAX_LOG_NOTE_LENGTH}
            placeholder={
              kind === "training"
                ? "Climbs, drills, sets, weights, how it felt…"
                : "Conditions, beta, how it felt…"
            }
          />
        </TextField>

        <JournalPhotoPicker uploads={photos} disabled={pending} needsDate={isUndatedSend} />

        <DetailsDisclosure
          title="Add details"
          isExpanded={detailsExpanded}
          onExpandedChange={setDetailsExpanded}
        >
          {isAscent && (
            <SendVideosField initialLinks={videos} onChange={setVideos} checked={videoChecked} />
          )}
          <div className="flex flex-col gap-4">
            <CompanionPicker
              value={companions}
              onChange={(value) => {
                if (pending) return;
                setCompanions(value);
                setCompanionsChanged(true);
              }}
              disabled={pending}
              editing={!!existingEntry}
              fetcher={companionFetcher}
              width="full"
            />
            {!isUndatedSend && <TagInput value={tags} onChange={setTags} width="full" />}
          </div>

          <p className="text-xs text-muted">
            Set your Send commentary and Journal and goals audiences in{" "}
            <AppLink href="/account">Account settings</AppLink>.
          </p>
        </DetailsDisclosure>

        {isUndatedSend && (
          <p className={`text-sm text-muted ${cardClass("sm", "inset")}`}>
            Without a date, this send stays out of your journal and can't keep tags or tagged
            friends.
          </p>
        )}

        {error && <InlineAlert>{error}</InlineAlert>}

        <div className="flex flex-wrap justify-end gap-2 border-t border-separator pt-4">
          {canAddAnother && (
            <Button variant="outline" isDisabled={pending} onPress={() => save(true)}>
              Save and add another
            </Button>
          )}
          <Button type="submit" isDisabled={pending}>
            {saveLabel(
              pending,
              photos,
              existingEntry ? "Save changes" : isUndatedSend ? "Save send" : "Save entry",
            )}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
