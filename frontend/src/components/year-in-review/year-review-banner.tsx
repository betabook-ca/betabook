import { Button } from "@heroui/react";
import { CalendarDays, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";

import { AppLink } from "@/components/ui/app-link";
import { useYearReviewStatus } from "@/components/year-in-review/year-review-status";
import { yearReviewPath } from "@/lib/year-review-share";
import { dismissFeatureAnnouncement } from "@/spa/lib/actions-client";

/** Paths the banner never shows on: the recap itself, someone else's recap
 * link, tutorials and the auth pages. */
function excluded(pathname: string, userId: string): boolean {
  return (
    pathname.startsWith(`/users/${userId}/year`) ||
    pathname.startsWith("/year/") ||
    pathname.startsWith("/tutorial") ||
    ["/sign-in", "/sign-up", "/forgot-password", "/reset-password", "/accept-terms"].includes(
      pathname,
    )
  );
}

/**
 * App-wide invitation to the climber's recap, Dec 1 – Jan 14. Renders
 * nothing until the recap's status is known, so it never shifts the page for
 * anyone it doesn't apply to. Dismissing it, or opening the recap, dismisses
 * that year's banner on every device.
 */
export function YearReviewBanner() {
  const status = useYearReviewStatus();
  const { pathname } = useLocation();
  const [hidden, setHidden] = useState<string | null>(null);
  const featureId = status?.featureId ?? null;
  // The year's id is the same for every account, so what this tab hid
  // carries the viewer too: another account signing in starts afresh.
  const hideKey = status ? `${status.userId}:${status.featureId}` : null;
  const onRecap = status ? pathname.startsWith(`/users/${status.userId}/year`) : false;
  const pending = status?.active === true && !status.dismissed;

  useEffect(() => {
    if (!featureId || !onRecap || !pending) return;
    // Opening the recap is the banner's job done; a failed save only means
    // the banner may show again on a later visit.
    void dismissFeatureAnnouncement(featureId).catch(() => null);
  }, [featureId, onRecap, pending]);
  if (onRecap && hideKey && hidden !== hideKey) setHidden(hideKey);

  if (!status || !featureId || !pending || hidden === hideKey) return null;
  if (excluded(pathname, status.userId)) return null;

  function dismiss() {
    if (!featureId) return;
    setHidden(hideKey);
    void dismissFeatureAnnouncement(featureId).catch(() => null);
  }

  return (
    <aside
      aria-label={`Your ${status.year} year in review`}
      className="mb-4 flex items-center gap-3 rounded-panel bg-accent px-4 py-3 text-accent-foreground"
    >
      <CalendarDays aria-hidden="true" className="size-5 shrink-0" />
      <p className="min-w-0 flex-1 text-sm font-medium">Your {status.year} in climbing is ready.</p>
      <AppLink
        href={yearReviewPath(status.userId, status.year)}
        className="shrink-0 rounded-full bg-accent-foreground px-3 py-1.5 text-sm font-semibold text-accent"
      >
        See your year
      </AppLink>
      <Button
        isIconOnly
        variant="ghost"
        size="sm"
        aria-label="Dismiss"
        className="shrink-0 text-accent-foreground"
        onPress={dismiss}
      >
        <X aria-hidden="true" className="size-4" />
      </Button>
    </aside>
  );
}
