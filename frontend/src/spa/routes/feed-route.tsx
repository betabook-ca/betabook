import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";

import { CurrentPageAuthCallout } from "@/components/auth/current-page-auth-callout";
import { FeedActivityNav } from "@/components/feed/feed-activity-nav";
import { FeedList } from "@/components/feed/feed-list";
import { useSendAlerts } from "@/components/feed/send-alerts-provider";
import { parseFeedDate, parseFeedView } from "@/lib/feed";
import { parseId } from "@/lib/parse-id";
import { markNotificationsRead } from "@/spa/lib/actions-client";
import { fetchApi } from "@/spa/lib/api";
import { useRouter } from "@/spa/lib/navigation";
import { useRetainedPage } from "@/spa/lib/use-retained-page";

export default function FeedRoute({ viewerId }: { viewerId: string | null }) {
  const [searchParams] = useSearchParams();
  const router = useRouter();
  const view = parseFeedView(searchParams.get("view") ?? undefined);
  const focusDate = parseFeedDate(searchParams.get("date"));
  const focusSend = parseId(searchParams.get("send"));
  const query = new URLSearchParams({ view });
  if (focusSend) query.set("send", String(focusSend));
  const { data, error, pending } = useRetainedPage({
    resource: "feed:FeedRoute",
    scope: viewerId,
    query: query.toString(),
    load: (signal) => fetchApi("/api/pages/feed", { query, signal, sessionEvents: true }),
    refine: async (previous, _oldView, signal) => ({
      ...previous,
      view,
      page: await fetchApi("/api/feed", { query, signal, sessionEvents: true }),
    }),
  });
  const { userId, count, refresh } = useSendAlerts();
  const known = viewerId !== null && userId === viewerId ? count : null;
  const checked = useRef<unknown>(null);
  useEffect(() => {
    if (!data || known === null) return;
    if (checked.current === data) {
      if (known > 0) router.refresh();
      return;
    }
    checked.current = data;
    if (known === 0) return;
    void markNotificationsRead().then(
      () => refresh(),
      () => {},
    );
  }, [data, known, refresh, router]);
  if (!viewerId) return <CurrentPageAuthCallout />;
  return (
    <FeedList
      viewerId={viewerId}
      initialPage={data?.page}
      view={data?.view ?? view}
      pending={pending || (!data && !error)}
      error={Boolean(error)}
      onRetry={router.refresh}
      hasFriends={data?.hasFriends ?? false}
      focusDate={focusDate}
      focusSend={focusSend}
      toolbar={<FeedActivityNav view={view} />}
    />
  );
}
