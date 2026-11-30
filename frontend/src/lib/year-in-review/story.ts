import type { ClimbType } from "@/lib/grades";
import type { PyramidRow } from "@/lib/user-analytics";

import type { DayHighlight, TripCard, YearReview } from "./types";

/** One card of the playable recap. Each draws on a chapter the page already
 * has, and a chapter the year didn't earn has no card. */
export type StorySlide =
  | { kind: "title"; year: number }
  | { kind: "days"; daysOut: number; byMonth: number[]; peakMonth: number | null }
  | { kind: "totals"; sends: number; areas: number }
  | { kind: "rampage"; type: ClimbType; day: DayHighlight }
  | { kind: "hardest"; type: ClimbType; label: string; climbName: string; dateSent: string }
  | { kind: "pyramid"; type: ClimbType; rows: PyramidRow[] }
  | {
      kind: "new-ground";
      areas: number;
      firstVisits: { name: string; days: number }[];
    }
  | { kind: "trip"; trip: TripCard; trips: number; totalDays: number }
  | { kind: "partner"; name: string; image: string | null; days: number }
  | { kind: "project"; climbName: string; label: string; sessions: number }
  | { kind: "pump"; climbName: string; label: string; rating: number }
  | { kind: "outro"; year: number };

/** The pyramid card keeps its hardest grades: a long tail of easy grades
 * would shrink every bar to a sliver. */
const PYRAMID_ROWS = 8;
const FIRST_VISITS = 3;

/** The cards for a year, in playing order. A year with nothing logged has
 * none, so the player doesn't show. */
export function storySlides(review: YearReview): StorySlide[] {
  if (!review.active) return [];
  const { year, chapters: c } = review;
  const slides: StorySlide[] = [{ kind: "title", year }];

  const peak = c.calendar?.peakMonth.month ?? null;
  slides.push({
    kind: "days",
    daysOut: c.days.daysOut,
    byMonth: c.days.byMonth,
    peakMonth: peak === null ? null : peak - 1,
  });
  if (c.intro.sends > 0)
    slides.push({ kind: "totals", sends: c.intro.sends, areas: c.intro.areasVisited });

  const rampages = (
    [
      ["boulder", c.boulderRampage],
      ["sport", c.sportRampage],
      ["trad", c.tradRampage],
    ] as const
  ).flatMap(([type, day]) => (day ? [{ type, day }] : []));
  const biggest = rampages.toSorted((a, b) => b.day.sends - a.day.sends)[0];
  if (biggest) slides.push({ kind: "rampage", ...biggest });

  const hardest = c.hardest.disciplines[0];
  const top = hardest?.rows[0];
  if (hardest && top)
    slides.push({
      kind: "hardest",
      type: hardest.type,
      label: top.label,
      climbName: top.climbName,
      dateSent: top.dateSent,
    });

  const pyramid = c.pyramids.disciplines[0];
  if (pyramid)
    slides.push({ kind: "pyramid", type: pyramid.type, rows: pyramid.rows.slice(0, PYRAMID_ROWS) });

  if (c.newGround)
    slides.push({
      kind: "new-ground",
      areas: c.newGround.areas,
      firstVisits: c.newGround.firstVisits
        .slice(0, FIRST_VISITS)
        .map(({ place, days }) => ({ name: place.name, days })),
    });

  const trip = c.trips?.biggest;
  if (c.trips && trip)
    slides.push({
      kind: "trip",
      trip,
      trips: c.trips.trips.length,
      totalDays: c.trips.totalDays,
    });

  if (c.partner)
    slides.push({
      kind: "partner",
      name: c.partner.partner.name,
      image: c.partner.partner.image,
      days: c.partner.days,
    });

  const project = c.gotAway?.climbs[0];
  const pump = c.notWorthThePump?.climbs[0];
  if (project)
    slides.push({
      kind: "project",
      climbName: project.climbName,
      label: project.label,
      sessions: project.sessions,
    });
  else if (pump)
    slides.push({
      kind: "pump",
      climbName: pump.climbName,
      label: pump.label,
      rating: pump.rating,
    });

  slides.push({ kind: "outro", year });
  return slides;
}
