import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { fetchApi, type ApiResponse } from "@/spa/lib/api";

type Status = ApiResponse<"/api/year-review/status">;
/** The signed-in climber's recap while it is promoted (Dec 1 – Jan 14). */
export type YearReviewStatus = Extract<Status, { year: number }>;

const StatusContext = createContext<YearReviewStatus | null>(null);

/**
 * Reads the climber's recap status once per signed-in viewer, for the banner
 * and the journal card together. The Worker decides the window from the
 * request's timezone, so outside Dec 1 – Jan 14 the status is null. Without
 * this provider, both render nothing.
 */
export function YearReviewStatusProvider({
  viewerId,
  children,
}: {
  viewerId: string | null;
  children: ReactNode;
}) {
  const [loaded, setLoaded] = useState<Status | null>(null);
  useEffect(() => {
    if (!viewerId) return;
    const controller = new AbortController();
    async function load() {
      const status = await fetchApi("/api/year-review/status", { signal: controller.signal });
      if (!controller.signal.aborted) setLoaded(status);
    }
    // No banner is the safe failure.
    load().catch(() => null);
    return () => controller.abort();
  }, [viewerId]);
  const status = loaded && loaded.userId === viewerId && loaded.year !== null ? loaded : null;
  return <StatusContext.Provider value={status}>{children}</StatusContext.Provider>;
}

export function useYearReviewStatus(): YearReviewStatus | null {
  return useContext(StatusContext);
}
