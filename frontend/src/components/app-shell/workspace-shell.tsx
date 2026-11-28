"use client";

import type { ReactNode } from "react";

import { useSendAlertCount } from "@/components/feed/send-alerts-provider";
import { FriendRequestBadge, friendSendsCount } from "@/components/friends/friend-request-badge";
import { useFriendRequestCount } from "@/components/friends/friend-requests-provider";
import { SectionNavigation } from "@/components/ui/section-navigation";
import { PageTitle } from "@/components/ui/typography";
import { AREA_LABELS, workspaceTabs, type PrimaryArea } from "@/lib/app-navigation";
import { usePathname } from "@/spa/lib/navigation";

type SectionTab = { label: string; href: string; current: boolean; badge?: ReactNode };

export function WorkspaceShell({
  area,
  userId,
  children,
}: {
  area: Exclude<PrimaryArea, "account">;
  userId: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const requestCount = useFriendRequestCount();
  const sendCount = useSendAlertCount();
  const badges: Record<string, ReactNode> =
    area === "community"
      ? {
          "/feed": sendCount > 0 && (
            <FriendRequestBadge count={sendCount} label={friendSendsCount} />
          ),
          "/friends": requestCount > 0 && <FriendRequestBadge count={requestCount} />,
        }
      : {};
  const tabs = workspaceTabs(area, userId).map((tab) => ({
    ...tab,
    badge: badges[tab.href],
    current:
      pathname === tab.href || tab.roots.includes(pathname) || pathname.startsWith(`${tab.href}/`),
  }));
  return (
    <WorkspaceSection title={AREA_LABELS[area]} tabs={tabs}>
      {children}
    </WorkspaceSection>
  );
}

/** Shared task-first frame, also used by tutorials with lesson-local links. */
export function WorkspaceSection({
  title,
  tabs,
  children,
}: {
  title: string;
  tabs: readonly SectionTab[];
  children: ReactNode;
}) {
  return (
    <section
      aria-label={`${title} workspace`}
      className={`flex min-w-0 flex-col gap-4 ${title === AREA_LABELS.logbook ? "max-w-5xl" : ""}`}
    >
      <PageTitle className="max-md:sr-only">
        <span className="sr-only">{tabs.find((tab) => tab.current)?.label ?? title} · </span>
        {title}
      </PageTitle>
      <SectionNavigation label={`${title} sections`} tabs={tabs} appearance="workspace" />
      {children}
    </section>
  );
}
