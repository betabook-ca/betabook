import { clsx } from "clsx";
import type { ReactNode } from "react";

import { ActivityIcon, type ActivityKind } from "@/components/climbing/activity-icon";
import { RowComment, RowTitleLink } from "@/components/ui/list-row";
import { rowActionsClass, RowActionsProvider, useLongPressRow } from "@/components/ui/row-actions";
import { formatDate, formatMonth, formatWeekday } from "@/lib/format-date";

const STATUS_LABELS: Record<ActivityKind, string> = {
  send: "Sent",
  repeat: "Repeat",
  session: "Session",
  training: "Training",
};

export function JournalEntryStatus({
  kind,
  label = STATUS_LABELS[kind],
  icon = true,
}: {
  kind: ActivityKind;
  label?: string;
  icon?: boolean;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1",
        kind === "send"
          ? "font-medium text-success-soft-foreground"
          : kind === "repeat"
            ? "text-muted"
            : "text-foreground",
      )}
    >
      {icon && <ActivityIcon kind={kind} />}
      <span>{label}</span>
    </span>
  );
}

/** Every list of sends and journal entries prints a row the same way, reading
 * left to right, with the grade and stars at the far edge as a column:
 *
 *     [date or avatar]  Title                     grade · stars
 *                       (icon) Status · where or when         [edit]
 *                       Note
 *
 * A narrow leading column — the date, or on a climb's page the climber —
 * anchors each row while its notes use the reading column. The edit button
 * ends the short status line, so it takes no column of its own.
 *
 * Catalog climb rows (area pages, Find climbs) use the same shape so a climb
 * reads the same wherever it's listed: the discipline takes the status spot
 * and the ascent count ends the status line as its `aside`. */
export function JournalEntryLayout({
  leading,
  title,
  href,
  linkLabel,
  location,
  grade,
  status,
  aside,
  date,
  dateDisplay = "full",
  tags,
  comment,
  photos,
  media,
  actions,
  padded = false,
}: {
  /** Replaces the date column, e.g. with the climber's avatar. */
  leading?: ReactNode;
  title: ReactNode;
  href?: string;
  /** The title link's accessible name, when the visible title alone is ambiguous. */
  linkLabel?: string;
  location?: ReactNode;
  grade?: ReactNode;
  status?: ReactNode;
  /** A value at the right end of the status line, under the grade — a
   * catalog row's ascent count. */
  aside?: ReactNode;
  date: string | null;
  dateDisplay?: "full" | "day" | "continued" | "grouped";
  tags?: ReactNode;
  comment?: string | null;
  photos?: ReactNode;
  /** Below the comment — a send's video control. */
  media?: ReactNode;
  actions?: ReactNode;
  /** Pads the row's own sides, for a list without padding of its own, and
   * highlights it on hover and focus like a ListRow. The press layer then
   * stays inside the row instead of bleeding past it. */
  padded?: boolean;
}) {
  const longPress = useLongPressRow();
  const rowClass = padded
    ? clsx(
        rowActionsClass(false),
        "px-4 focus-within:bg-surface-secondary/60 hover:bg-surface-secondary/60",
      )
    : rowActionsClass(true);

  const header = (
    <>
      <div className="flex items-start">
        <div className="flex min-w-0 flex-1 items-baseline gap-x-3">
          <div className="min-w-0 flex-1 text-base leading-6 font-bold [overflow-wrap:anywhere]">
            {href ? (
              <RowTitleLink href={href} aria-label={linkLabel} className="leading-6 font-bold">
                {title}
              </RowTitleLink>
            ) : (
              title
            )}
          </div>
          {grade && (
            <div className="inline-flex shrink-0 items-baseline text-sm leading-6 tabular-nums">
              {grade}
            </div>
          )}
        </div>
      </div>
      <div className="mt-1 flex min-h-6 items-center gap-1.5 text-sm text-muted">
        {status && <div className="flex shrink-0 items-center">{status}</div>}
        {status && location && <span aria-hidden>·</span>}
        {location && <div className="relative z-10 max-w-full min-w-0 truncate">{location}</div>}
        {aside && <div className="ml-auto shrink-0 pl-2 text-xs tabular-nums">{aside}</div>}
        {actions && (
          // The negative margins keep the button's tap target from growing
          // the line, and line its icon up with the grade's right edge.
          <div
            className={clsx(
              "relative z-10 -my-1 -mr-2 shrink-0 pointer-coarse:-my-2.5 pointer-coarse:-mr-3.5",
              !aside && "ml-auto",
            )}
          >
            <RowActionsProvider value={longPress.context}>{actions}</RowActionsProvider>
          </div>
        )}
      </div>
    </>
  );

  const body = <EntryBody comment={comment} photos={photos} tags={tags} media={media} />;

  if (leading != null) {
    // A person's row: the avatar centres on the name and its status line
    // rather than on the whole row, and the note reads from the row's own
    // edge rather than indenting past the avatar.
    return (
      <article
        {...longPress.rowProps}
        className={clsx("relative isolate scroll-mt-14 py-3", rowClass)}
      >
        <div className="flex items-center gap-3">
          <div className="relative z-10 shrink-0">{leading}</div>
          {/* Not positioned, so the name's link covers the whole row. */}
          <div className="min-w-0 flex-1">{header}</div>
        </div>
        {body}
        {longPress.anchor}
      </article>
    );
  }

  return (
    <article
      {...longPress.rowProps}
      className={clsx(
        "relative isolate scroll-mt-14 py-3",
        rowClass,
        dateDisplay !== "grouped" &&
          "grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-x-3 sm:grid-cols-[3.5rem_minmax(0,1fr)] sm:gap-x-4",
        dateDisplay === "continued" &&
          "before:absolute before:inset-x-0 before:top-0 before:col-start-2 before:h-px before:bg-separator",
      )}
    >
      {dateDisplay !== "grouped" && <DateColumn date={date} dateDisplay={dateDisplay} />}
      {/* Beside a date column, the title link's overlay stops at the text
       * column. Without one, the article bounds it, so a padded row's sides
       * open the entry too. */}
      <div className={clsx("min-w-0", dateDisplay !== "grouped" && "relative")}>
        {header}
        {body}
      </div>
      {longPress.anchor}
    </article>
  );
}

function DateColumn({
  date,
  dateDisplay,
}: {
  date: string | null;
  dateDisplay: "full" | "day" | "continued";
}) {
  const weekday = date && formatWeekday(date);
  return (
    <div>
      {date && weekday ? (
        <time dateTime={date} className="flex flex-col text-date-ink">
          <span className="sr-only">{formatDate(date)}</span>
          <span
            aria-hidden
            className={clsx(
              "font-display text-2xl leading-6 font-normal tabular-nums",
              dateDisplay === "continued" && "invisible",
            )}
          >
            {Number(date.slice(-2))}
          </span>
          <span
            aria-hidden
            className={clsx(
              "mt-1 flex min-h-6 items-center text-xs font-medium uppercase",
              dateDisplay === "continued" && "invisible",
            )}
          >
            {dateDisplay === "full" ? formatMonth(date.slice(0, 7)) : weekday}
          </span>
        </time>
      ) : (
        <span className="text-xs text-muted">{date || "Date unknown"}</span>
      )}
    </div>
  );
}

function EntryBody({
  comment,
  photos,
  tags,
  media,
}: {
  comment?: string | null;
  photos?: ReactNode;
  tags?: ReactNode;
  media?: ReactNode;
}) {
  return (
    <>
      {comment && <RowComment className="mt-1.5">{comment}</RowComment>}
      {photos && <div className="mt-2">{photos}</div>}
      {tags && (
        <div className="relative z-10 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          {tags}
        </div>
      )}
      {media && <div className="relative z-10 mt-2 flex">{media}</div>}
    </>
  );
}
