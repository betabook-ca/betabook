import { clsx } from "clsx";

import { AreaBreadcrumb } from "@/components/areas/area-breadcrumb";
import { Grade } from "@/components/climbing/grade";
import { GradeLabel } from "@/components/climbing/grade-label";
import { EntryActionsMenu } from "@/components/journal/entry-actions-menu";
import { JournalCompanions } from "@/components/journal/journal-companions";
import { JournalEntryLayout, JournalEntryStatus } from "@/components/journal/journal-entry-layout";
import { JournalPhotos } from "@/components/journal/journal-photos";
import { sendVideoMedia } from "@/components/sends/send-video-media";
import { AppLink } from "@/components/ui/app-link";
import type { AreaBreadcrumbs } from "@/lib/catalog-types";
import { journalFilterToSearchParams, type JournalFilter } from "@/lib/filters/journal-filter";
import { activityGrade } from "@/lib/grades";
import type { JournalEntry } from "@/lib/logbook-types";
import { climbHref } from "@/lib/slug";

function tagHref(userId: string, filter: JournalFilter, tag: string): string {
  const params = journalFilterToSearchParams({
    ...filter,
    tags: filter.tags.includes(tag)
      ? filter.tags.filter((value) => value !== tag)
      : [...filter.tags, tag],
  });
  const query = params.toString();
  const base = `/users/${userId}/journal`;
  return query ? `${base}?${query}` : base;
}

/** The entry's tagged friends and hashtags, or nothing when it has neither. */
function entryTags({
  entry,
  userId,
  filter,
  linkTags,
}: {
  entry: JournalEntry;
  userId: string;
  filter: JournalFilter;
  linkTags: boolean;
}) {
  const hasCompanions = (entry.companions?.length ?? 0) > 0;
  if (entry.tags.length === 0 && !hasCompanions) return undefined;
  return (
    <>
      {/* Only with someone to name. It's a client component, so its entry id
       * would otherwise reach a page, like a trip link's, that names no one. */}
      {hasCompanions && (
        <JournalCompanions entryId={entry.id} initialCompanions={entry.companions} />
      )}
      {entry.tags.map((tag) => {
        if (!linkTags) {
          return (
            <span key={tag} className="text-xs text-muted">
              #{tag}
            </span>
          );
        }
        const active = filter.tags.includes(tag);
        return (
          <AppLink
            key={tag}
            href={tagHref(userId, filter, tag)}
            aria-current={active ? "page" : undefined}
            // Starts with the visible "#tag", so voice control can say it.
            aria-label={active ? `#${tag}, clear filter` : `#${tag}, filter journal`}
            className={clsx(
              "text-xs no-underline transition-colors hover:text-foreground",
              active ? "font-medium text-foreground underline underline-offset-4" : "text-muted",
            )}
          >
            #{tag}
          </AppLink>
        );
      })}
    </>
  );
}

export function JournalEntryRow({
  entry,
  isOwner,
  userId,
  filter,
  areaBreadcrumbs,
  linkTags = true,
  dateDisplay,
}: {
  entry: JournalEntry;
  isOwner: boolean;
  userId: string;
  filter: JournalFilter;
  areaBreadcrumbs: AreaBreadcrumbs;
  /** Hashtags link to the Journal filtered by them. Off for a trip link's
   * readers, who can't open the Journal. */
  linkTags?: boolean;
  dateDisplay?: "day" | "continued" | "grouped";
}) {
  const grade = activityGrade(entry.climbType, entry.climbGrade, entry.sent, entry.reportedGrade);
  const status = (
    <JournalEntryStatus
      kind={
        entry.isAscent
          ? "send"
          : entry.kind === "training"
            ? "training"
            : entry.sent
              ? "repeat"
              : "session"
      }
    />
  );
  const tags = entryTags({ entry, userId, filter, linkTags });
  const photos = entry.photos.length > 0 && (
    <JournalPhotos
      photos={entry.photos}
      subject={entry.climbName ?? (entry.kind === "training" ? "Training" : "this session")}
      date={entry.entryDate}
    />
  );
  const actions = isOwner ? <EntryActionsMenu entry={entry} /> : undefined;

  if (
    entry.climbId != null &&
    entry.climbName != null &&
    entry.climbType != null &&
    entry.areaId != null &&
    entry.areaName != null
  ) {
    return (
      <JournalEntryLayout
        title={entry.climbName}
        href={climbHref(entry.climbId, entry.climbName)}
        location={
          <AreaBreadcrumb
            areaId={entry.areaId}
            areaName={entry.areaName}
            ancestors={areaBreadcrumbs[entry.areaId] ?? []}
          />
        }
        grade={
          grade ? (
            <Grade>
              <span title={entry.reportedGrade != null ? "Climber's grade" : "Posted grade"}>
                <GradeLabel type={grade.type} grade={grade.grade} />
              </span>
            </Grade>
          ) : undefined
        }
        status={status}
        date={entry.entryDate}
        dateDisplay={dateDisplay}
        tags={tags}
        comment={entry.body}
        photos={photos}
        media={sendVideoMedia(entry.videos, entry.climbName)}
        actions={actions}
      />
    );
  }

  return (
    <JournalEntryLayout
      title={entry.climbName ?? (entry.kind === "training" ? "Training" : "Unknown climb")}
      tags={tags}
      status={status}
      date={entry.entryDate}
      dateDisplay={dateDisplay}
      comment={entry.body}
      photos={photos}
      actions={actions}
    />
  );
}
