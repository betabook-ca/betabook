"use client";

import { clsx } from "clsx";
import { ChevronRight, Trophy } from "lucide-react";
import { useId, useState, useEffect, useRef } from "react";

import { AreaBreadcrumb } from "@/components/areas/area-breadcrumb";
import { ActivityIcon } from "@/components/climbing/activity-icon";
import { Grade } from "@/components/climbing/grade";
import { GradeLabel } from "@/components/climbing/grade-label";
import { CompanionList } from "@/components/journal/companion-list";
import { JournalEntryStatus } from "@/components/journal/journal-entry-layout";
import { JournalPhotos } from "@/components/journal/journal-photos";
import { GradeFeelArrow } from "@/components/sends/send-grade-cell";
import { SendVideoPosters } from "@/components/sends/send-video";
import { AppLink } from "@/components/ui/app-link";
import { cardClass } from "@/components/ui/card";
import { RowComment } from "@/components/ui/list-row";
import { UserAvatar } from "@/components/ui/user-avatar";
import { feedDayHref, type FeedView } from "@/lib/feed";
import type { FeedEntry } from "@/lib/feed-groups";
import { formatDate } from "@/lib/format-date";
import { activityGrade } from "@/lib/grades";
import { ASCENT_STYLE_LABELS } from "@/lib/sends";
import { climbHref } from "@/lib/slug";

type Activity = FeedEntry["activity"];

function outcome(activity: Activity) {
  if (activity.kind === "goal")
    return <JournalEntryStatus kind="send" label="Goal accomplished" icon={false} />;
  return (
    <JournalEntryStatus
      kind={activity.kind}
      label={
        activity.kind === "send" && activity.ascentStyle
          ? ASCENT_STYLE_LABELS[activity.ascentStyle]
          : undefined
      }
      icon={false}
    />
  );
}

function useActivityExpansion(targetIndex: number, focusSend: number | null | undefined) {
  const [expanded, setExpanded] = useState(targetIndex >= 2);
  const focusedHiddenSend = targetIndex >= 2 ? focusSend : null;
  const [previousTarget, setPreviousTarget] = useState(focusedHiddenSend);
  if (focusedHiddenSend !== previousTarget) {
    setPreviousTarget(focusedHiddenSend);
    if (focusedHiddenSend) setExpanded(true);
  }
  return [expanded, setExpanded] as const;
}

/** One climb (or connected training group); source entries retain their own author and outcome. */
export function FeedActivityCard({
  entries,
  view,
  links = true,
  focusSend,
}: {
  focusSend?: number | null;
  entries: FeedEntry[];
  view: FeedView;
  /** Tutorials reuse the real display without sending sample IDs to app destinations. */
  links?: boolean;
}) {
  const targetIndex = entries.findIndex(
    ({ activity }) => activity.kind === "send" && activity.id === focusSend,
  );
  const [expanded, setExpanded] = useActivityExpansion(targetIndex, focusSend);
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (targetIndex < 0) return;
    const row = target.current;
    if (!row) return;
    row.closest("article")?.scrollIntoView({ block: "start" });
    row.focus({ preventScroll: true });
  }, [focusSend, targetIndex]);
  const moreId = useId();
  const first = entries[0];
  if (!first) return null;
  const { activity } = first;
  const title = activity.goalTitle ?? activity.climbName ?? "Training";
  const hiddenSummary = (["send", "session", "repeat", "training"] as const)
    .map((kind) => {
      const count = entries.slice(2).filter((entry) => entry.activity.kind === kind).length;
      return count
        ? `${count} ${kind === "training" ? "training update" : kind}${count === 1 ? "" : "s"}`
        : null;
    })
    .filter(Boolean)
    .join(" · ");
  const targetActivity = entries[targetIndex]?.activity;
  const targetProps = {
    ref: target,
    tabIndex: -1,
    className: clsx("py-3 outline-none", entries.length > 1 && "rounded-panel bg-accent/10"),
  };
  const row = ({ day, activity: item }: FeedEntry) => {
    const grade = activityGrade(
      item.climbType,
      item.climbGrade,
      item.kind === "send" || item.kind === "repeat",
      item.reportedGrade,
    );
    return (
      <div
        key={`${day.userId}:${item.kind}:${item.id}`}
        {...(item === targetActivity ? targetProps : { className: "py-3" })}
      >
        <div className="flex gap-3">
          {item.kind === "goal" ? (
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-success-soft text-accent-soft-foreground">
              <Trophy aria-hidden className="size-4" />
            </span>
          ) : (
            <ActivityIcon kind={item.kind} className="mt-0 sm:mt-1" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-3">
              <div className="flex min-h-8 min-w-0 flex-1 flex-col items-start gap-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-2">
                <div className="flex min-w-0 items-center gap-2">
                  <UserAvatar name={day.name} image={day.image} size="xs" />
                  {links ? (
                    <AppLink
                      href={`/users/${day.userId}`}
                      className="text-sm font-medium break-words text-foreground"
                    >
                      {day.name}
                    </AppLink>
                  ) : (
                    <span className="text-sm font-medium break-words">{day.name}</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm whitespace-nowrap">{outcome(item)}</span>
                  {grade && (
                    <Grade className="whitespace-nowrap">
                      <span title={item.reportedGrade != null ? "Climber's grade" : "Posted grade"}>
                        <GradeLabel type={grade.type} grade={grade.grade} />
                      </span>
                      {(item.kind === "send" || item.kind === "repeat") && item.gradeFeel && (
                        <GradeFeelArrow gradeFeel={item.gradeFeel} />
                      )}
                    </Grade>
                  )}
                </div>
              </div>
              {links && item.kind !== "goal" && (
                <AppLink
                  href={feedDayHref(day, view)}
                  prefetch={false}
                  aria-label={`View day for ${day.name} on ${formatDate(day.date)}`}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 text-xs text-muted sm:pointer-fine:min-h-8"
                >
                  <span className="hidden sm:inline">View day</span>
                  <ChevronRight aria-hidden className="size-4" />
                </AppLink>
              )}
            </div>
            {entries.length === 1 && view === "all" && !!item.companions?.length && (
              <CompanionList companions={item.companions} profileLinks={links} />
            )}
          </div>
        </div>
        {/* Outside the icon column so the note reads from the card's own left edge. */}
        {item.body && (
          <RowComment fullWidth className="mt-1" expandLabel="Read more" collapseLabel="Read less">
            {item.body}
          </RowComment>
        )}
        <JournalPhotos
          photos={item.photos}
          subject={item.climbName ?? title}
          date={day.date}
          className="mt-2"
        />
        {item.kind === "send" && (
          <SendVideoPosters
            videoUrls={item.videos}
            title={`${day.name} on ${item.climbName ?? title}`}
            className="mt-2"
          />
        )}
      </div>
    );
  };
  return (
    <article aria-label={title} className={cardClass("none", "bordered")}>
      <header className="px-4 pt-3 pb-2">
        <h3 className="text-base font-bold break-words">
          {links && activity.climbId != null && activity.climbName ? (
            <AppLink
              className="inline font-bold"
              href={climbHref(activity.climbId, activity.climbName)}
            >
              {title}
            </AppLink>
          ) : (
            title
          )}
        </h3>
        {activity.areaId != null &&
          activity.areaName &&
          (links ? (
            <AreaBreadcrumb
              areaId={activity.areaId}
              areaName={activity.areaName}
              ancestors={activity.areaAncestors ?? []}
            />
          ) : (
            <span className="text-xs text-muted">{activity.areaName}</span>
          ))}
      </header>
      <div className="mx-4 divide-y divide-separator border-t border-separator">
        {entries.slice(0, 2).map(row)}
        {entries.length > 2 && (
          <div>
            {/* Rendered only while open: a hidden row would keep a started
             * video playing out of sight. The container stays for aria-controls. */}
            <div id={moreId} hidden={!expanded} className="divide-y divide-separator">
              {expanded && entries.slice(2).map(row)}
            </div>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={moreId}
              onClick={() => setExpanded((previous) => !previous)}
              className={clsx(
                "block w-full cursor-pointer py-3 text-left text-sm font-medium text-link focus-visible:status-focused",
                expanded && "border-t border-separator",
              )}
            >
              {expanded ? "Show less activity" : `Show more: ${hiddenSummary}`}
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
