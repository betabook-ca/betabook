import { clsx } from "clsx";
import { Fragment, useEffect, useRef } from "react";

import { FeedActivityCard } from "@/components/feed/feed-activity-card";
import { AppLink } from "@/components/ui/app-link";
import type { FeedDay } from "@/lib/community-types";
import { feedDayHref, type FeedView } from "@/lib/feed";
import { buildFeedCards, type FeedCard } from "@/lib/feed-groups";
import { formatDate } from "@/lib/format-date";

export function FeedTimeline({
  days,
  view,
  links = true,
  focusSend,
  focusDate: linkedDate = null,
}: {
  focusSend?: number | null;
  days: FeedDay[];
  view: FeedView;
  links?: boolean;
  /** A date to scroll to and highlight once its section is on the page. */
  focusDate?: string | null;
}) {
  const focusDate = focusSend ? null : linkedDate;
  const focused = useRef<HTMLElement>(null);
  const loadedFocusDate = days.find((day) => day.date === focusDate)?.date;
  useEffect(() => {
    if (!loadedFocusDate) return;
    focused.current?.scrollIntoView({ block: "start" });
    focused.current?.focus({ preventScroll: true });
  }, [loadedFocusDate]);
  const dates = new Map<string, FeedCard[]>();
  for (const card of buildFeedCards(days, view)) {
    const date = card.kind === "group" ? card.date : card.day.date;
    const cards = dates.get(date) ?? [];
    cards.push(card);
    dates.set(date, cards);
  }
  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      {[...dates].map(([date, cards]) => (
        <section
          key={date}
          ref={date === focusDate ? focused : undefined}
          tabIndex={date === focusDate ? -1 : undefined}
          aria-label={formatDate(date)}
          aria-current={date === focusDate ? "date" : undefined}
          className={clsx(
            "flex min-w-0 scroll-mt-20 flex-col gap-3",
            date === focusDate &&
              "-mx-3 rounded-panel bg-accent/5 p-3 ring-1 ring-accent/30 outline-none",
          )}
        >
          <h2 className="flex items-center gap-3 text-xs font-medium text-muted">
            <time dateTime={date}>{formatDate(date)}</time>
            <span aria-hidden className="h-px flex-1 bg-separator" />
          </h2>
          {cards.map((card) => {
            if (card.kind === "group")
              return (
                <FeedActivityCard
                  focusSend={focusSend}
                  key={card.key}
                  entries={card.entries}
                  view={view}
                  links={links}
                />
              );
            const { day } = card;
            const remaining =
              day.sends +
              day.repeats +
              day.sessions +
              day.training +
              day.goals -
              day.activities.length;
            const more = `${remaining} more ${remaining === 1 ? "activity" : "activities"} from ${day.name}`;
            return (
              <Fragment key={card.key}>
                {day.activities.map((activity) => (
                  <FeedActivityCard
                    key={`${activity.kind}:${activity.id}`}
                    focusSend={focusSend}
                    entries={[{ day, activity }]}
                    view={view}
                    links={links}
                  />
                ))}
                {remaining > 0 &&
                  (links ? (
                    <AppLink
                      href={feedDayHref(day, view)}
                      prefetch={false}
                      className="self-start py-2 text-sm"
                    >
                      See {more}
                    </AppLink>
                  ) : (
                    <p className="text-sm text-muted">{more}</p>
                  ))}
              </Fragment>
            );
          })}
        </section>
      ))}
    </div>
  );
}
