import type { ReactNode } from "react";

import { AreaBreadcrumb } from "@/components/areas/area-breadcrumb";
import { BrokenChip } from "@/components/climbing/broken-chip";
import { DisciplineChip } from "@/components/climbing/discipline-chip";
import { Grade } from "@/components/climbing/grade";
import { GradeWithTrend } from "@/components/climbing/grade-with-trend";
import { RatingStars } from "@/components/climbing/rating-stars";
import { JournalEntryLayout } from "@/components/journal/journal-entry-layout";
import type { ClimbWithAreaName } from "@/lib/catalog-types";
import { formatCount } from "@/lib/format";
import { climbHref } from "@/lib/slug";

/** Catalog navigation row for area listings and full-page climb search
 * results. Same shape as a journal row, so a climb reads the same wherever
 * it's listed:
 *
 *     [✓]  Climb name                         V4 (V5↑) · 3.9★
 *          [Boulder] · Crag / Wall / Boulder       16 ascents
 */
export function CatalogClimbRow({
  climb,
  ancestors,
  stats,
  leading,
  href,
  linkLabel,
}: {
  climb: ClimbWithAreaName;
  ancestors: { id: number; name: string }[];
  stats?: { avgRating: number | null; sendCount: number; avgSuggestedGrade?: number | null };
  leading?: ReactNode;
  href?: string;
  linkLabel?: string;
}) {
  const rating = stats?.avgRating ?? null;
  return (
    <li>
      <JournalEntryLayout
        // A search row's action is `false` when it has none; without a
        // leading slot the row starts at the title.
        leading={leading || undefined}
        title={climb.name}
        href={href ?? climbHref(climb.id, climb.name)}
        linkLabel={linkLabel}
        grade={
          <span className="inline-flex items-center gap-2">
            <Grade>
              <GradeWithTrend
                type={climb.type}
                grade={climb.grade}
                avgSuggestedGrade={stats?.avgSuggestedGrade ?? null}
              />
            </Grade>
            {/* Like a send row, an unrated climb's line ends at its grade. */}
            {rating != null && (
              <>
                <span aria-hidden className="text-muted">
                  ·
                </span>
                <RatingStars rating={rating} precision="decimal" />
              </>
            )}
          </span>
        }
        status={
          // Above the title link's overlay, so the Broken chip's "Broken
          // since" tooltip shows and a click on a chip doesn't open the climb.
          <span className="relative z-10 inline-flex items-center gap-1">
            <DisciplineChip type={climb.type} />
            {climb.brokenOn && <BrokenChip brokenOn={climb.brokenOn} />}
          </span>
        }
        location={
          <AreaBreadcrumb areaId={climb.areaId} areaName={climb.areaName} ancestors={ancestors} />
        }
        aside={formatCount(stats?.sendCount ?? 0, "ascent")}
        date={null}
        dateDisplay="grouped"
        padded
      />
    </li>
  );
}
