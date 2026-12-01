import { CLIMB_TYPES, type ClimbType } from "@/lib/grades";
import { formatTripDates } from "@/lib/trips";
import type { PyramidRow } from "@/lib/user-analytics";

import type { DayHighlight, TripCard, YearReview } from "./types";

/** One card of the playable recap. Each draws on a chapter the page already
 * has, and a chapter the year didn't earn has no card. */
export type StorySlide =
  | { kind: "title"; year: number }
  | { kind: "days"; daysOut: number; byMonth: number[]; peakMonth: number | null }
  | {
      kind: "totals";
      sends: number;
      areas: number;
      byDiscipline: { type: ClimbType; sends: number }[];
    }
  | { kind: "rampage"; day: DayHighlight }
  | {
      kind: "hardest";
      /** The hardest send of each discipline, boulder, sport then trad. */
      sends: { type: ClimbType; label: string; climbName: string; dateSent: string }[];
    }
  | { kind: "pyramid"; type: ClimbType; rows: PyramidRow[] }
  | {
      kind: "new-ground";
      areas: number;
      firstVisits: { name: string; days: number }[];
    }
  | { kind: "trip"; trip: TripCard }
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
    slides.push({
      kind: "totals",
      sends: c.intro.sends,
      areas: c.intro.areasVisited,
      byDiscipline: c.intro.sendsByDiscipline,
    });

  // The story's big day is bouldering's: a session of problems, not routes.
  if (c.boulderRampage) slides.push({ kind: "rampage", day: c.boulderRampage });

  const hardest = CLIMB_TYPES.flatMap((type) => {
    const top = c.hardest.disciplines.find((ranking) => ranking.type === type)?.rows[0];
    return top
      ? [{ type, label: top.label, climbName: top.climbName, dateSent: top.dateSent }]
      : [];
  });
  if (hardest.length) slides.push({ kind: "hardest", sends: hardest });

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
  if (trip) slides.push({ kind: "trip", trip });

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

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const DISCIPLINE: Record<ClimbType, string> = { boulder: "Boulder", sport: "Sport", trad: "Trad" };

/** "Boulder 120 · Sport 70 · Trad 16", under the year's send count. */
export function disciplineBreakdown(byDiscipline: { type: ClimbType; sends: number }[]): string {
  return byDiscipline.map(({ type, sends }) => `${DISCIPLINE[type]} ${sends}`).join(" · ");
}

/** The two lines under the biggest trip, about that trip alone: what was
 * sent on it, then when and where. */
export function tripLines(trip: TripCard): [string, string] {
  const sent = [
    plural(trip.sends, "send"),
    trip.hardest.length ? `hardest ${trip.hardest.map((top) => top.label).join(", ")}` : "",
    trip.newGrades ? plural(trip.newGrades, "new grade") : "",
  ].filter(Boolean);
  const where = trip.location?.name ?? trip.roots.join(" + ");
  return [
    sent.join(" · "),
    [formatTripDates(trip.startDate, trip.endDate), where].filter(Boolean).join(" · "),
  ];
}
