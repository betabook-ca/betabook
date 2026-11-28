import { formatCount } from "@/lib/format";

function pendingRequestsCount(count: number) {
  return formatCount(count, "pending friend request");
}

/** Unread alerts count friends' send days, not individual sends. */
export function friendSendsCount(count: number) {
  return formatCount(count, "friend with new sends", "friends with new sends");
}

/** Names the visible badge total first, so the label contains the badge text (WCAG 2.5.3). */
export function withRequestCount(label: string, count: number, sends = 0) {
  const requests = formatCount(count, "pending friend request");
  const news = friendSendsCount(sends);
  if (count > 0 && sends > 0) {
    return `${label}, ${formatCount(count + sends, "update")}: ${requests} and ${news}`;
  }
  if (count > 0) return `${label}, ${requests}`;
  return sends > 0 ? `${label}, ${news}` : label;
}

export function FriendRequestDot({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`size-2.5 shrink-0 rounded-full border-2 border-background bg-danger ${className}`}
    />
  );
}

/** `decorative` for a control whose own label already names the count (see withRequestCount). */
export function FriendRequestBadge({
  count,
  label = pendingRequestsCount,
  decorative = false,
  compact = false,
  className = "",
}: {
  count: number | null;
  label?: (count: number) => string;
  decorative?: boolean;
  compact?: boolean;
  className?: string;
}) {
  if (!count || count < 1) return null;
  return (
    <span
      role={decorative ? undefined : "status"}
      aria-label={decorative ? undefined : label(count)}
      aria-hidden={decorative || undefined}
      className={`inline-flex items-center justify-center rounded-full bg-accent font-semibold text-accent-foreground ${compact ? "h-4 min-w-4 px-1 text-[10px] leading-none" : "min-w-5 px-1.5 py-0.5 text-xs"} ${className}`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
