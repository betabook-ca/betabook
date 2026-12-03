import { CLIMB_TYPES, type ClimbType } from "@/lib/grades";
import { formatTripDates } from "@/lib/trips";

import type { DayHighlight, TripCard, YearPlace, YearReview } from "./types";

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
      year: number;
      /** The hardest send of each discipline, boulder, sport then trad. */
      sends: { type: ClimbType; label: string; climbName: string; dateSent: string }[];
    }
  | {
      kind: "new-grades";
      /** Each discipline with a new grade this year, boulder, sport then
       * trad: its steps up, oldest first, the last the highest. */
      disciplines: {
        type: ClimbType;
        steps: {
          label: string;
          climbName: string;
          date: string;
          /** The climb's area under its parent, "Squamish › Grand Wall". */
          where: string | null;
          comment: string | null;
        }[];
        firstYear: { from: string; to: string } | null;
      }[];
    }
  | {
      kind: "new-ground";
      areas: number;
      firstVisits: { name: string; days: number }[];
    }
  | {
      kind: "home";
      name: string;
      /** The areas above it, "Canada › BC". */
      above: string | null;
      days: number;
      totalDays: number;
      sends: number;
      /** No one crag stood out: the card names the region the days shared. */
      spread: boolean;
      breakdown: { name: string; days: number }[];
    }
  | { kind: "trip"; trip: TripCard }
  | { kind: "partner"; name: string; image: string | null; days: number }
  | { kind: "project"; climbName: string; label: string; sessions: number; nextYear: number }
  | {
      kind: "pump";
      climbName: string;
      label: string;
      /** The climb's area under its parent, "Squamish › Grand Wall". */
      where: string | null;
      rating: number;
      /** The climber's own words about it, when a low-rated send has some. */
      comment: string | null;
    }
  | { kind: "outro"; year: number };

const FIRST_VISITS = 3;
/** The trail under a new grade keeps its last few steps. */
const NEW_GRADE_STEPS = 4;

type Chapters = YearReview["chapters"];

/** The hardest send of each discipline, boulder, sport then trad. */
function hardestSlide(c: Chapters, year: number): StorySlide | null {
  const sends = CLIMB_TYPES.flatMap((type) => {
    const top = c.hardest.disciplines.find((ranking) => ranking.type === type)?.rows[0];
    return top
      ? [{ type, label: top.label, climbName: top.climbName, dateSent: top.dateSent }]
      : [];
  });
  return sends.length ? { kind: "hardest", year, sends } : null;
}

/** Each discipline's steps up to a new grade, its last few kept. */
/** A climb's area and the one above it, for a card's small print. */
function where(place: YearPlace | null): string | null {
  return place?.trail.slice(-2).join(" › ") || null;
}

/** How many of the home crag's walls the card lists. */
const HOME_BREAKDOWN = 3;

function newGradesSlide(c: Chapters): StorySlide | null {
  const disciplines = CLIMB_TYPES.flatMap((type) => {
    const entry = c.newGrades?.disciplines.find((discipline) => discipline.type === type);
    return entry?.steps.length
      ? [
          {
            type,
            steps: entry.steps
              .slice(-NEW_GRADE_STEPS)
              .map(({ label, climbName, date, place, comment }) => ({
                label,
                climbName,
                date,
                where: where(place),
                comment,
              })),
            firstYear: entry.firstYear,
          },
        ]
      : [];
  });
  return disciplines.length ? { kind: "new-grades", disciplines } : null;
}

/** Lowest rated first; one the climber wrote about makes a better card. */
function pumpSlide(c: Chapters): StorySlide | null {
  const pumps = c.notWorthThePump?.climbs ?? [];
  const pump = pumps.find((climb) => climb.comment?.trim()) ?? pumps[0];
  return pump
    ? {
        kind: "pump",
        climbName: pump.climbName,
        label: pump.label,
        where: where(pump.place),
        rating: pump.rating,
        comment: pump.comment?.trim() || null,
      }
    : null;
}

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

  const hardest = hardestSlide(c, year);
  if (hardest) slides.push(hardest);
  const unlocked = newGradesSlide(c);
  if (unlocked) slides.push(unlocked);

  if (c.newGround)
    slides.push({
      kind: "new-ground",
      areas: c.newGround.areas,
      firstVisits: c.newGround.firstVisits
        .slice(0, FIRST_VISITS)
        .map(({ place, days }) => ({ name: place.name, days })),
    });

  const home = c.homeTurf;
  if (home)
    slides.push({
      kind: "home",
      name: home.place.name,
      above: home.place.trail.slice(0, -1).join(" › ") || null,
      days: home.days,
      totalDays: home.totalDays,
      sends: home.sends,
      spread: home.spread,
      breakdown: home.breakdown.slice(0, HOME_BREAKDOWN),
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
  if (project)
    slides.push({
      kind: "project",
      climbName: project.climbName,
      label: project.label,
      sessions: project.sessions,
      nextYear: year + 1,
    });

  const pump = pumpSlide(c);
  if (pump) slides.push(pump);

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

/** Who the story talks to: "you" on the owner's page, the owner by name on
 * a link. `whose` is the player's "Your" or "Sam's". */
export type Voice = { you: string; You: string; your: string; Your: string };
const STORY_DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

/** "2026-06-25" → "Jun 25, '26": short enough to sit beside a climb's name
 * on a story card. Through UTC, so the day never shifts with the viewer. */
export function storyDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return `${STORY_DATE.format(parsed)}, '${isoDate.slice(2, 4)}`;
}

export function voiceOf(whose: string): Voice {
  if (whose === "Your") return { you: "you", You: "You", your: "your", Your: "Your" };
  const name = whose.replace(/['’]s$/, "");
  return { you: name, You: name, your: whose, Your: whose };
}

/** The days card's line for the busiest month (1–12). */
export function busiestMonthLine(month: number, monthName: string, voice: Voice): string {
  if (month <= 2) return `New year, same obsession. ${monthName} was ${voice.your} peak.`;
  if (month <= 5) return `Winter training paid off—${voice.you} broke out in ${monthName}.`;
  if (month <= 8) return `Chasing long days and late sunsets—${monthName} was peak season.`;
  if (month === 9) return "Sendtember lived up to the hype.";
  if (month === 10) return `Rocktober delivered—crisp temps and ${voice.your} busiest month.`;
  return `No off-season for ${voice.you}. ${monthName} was a mad dash to the finish.`;
}

/** The hardest card's headline, by how many disciplines it covers. */
export function hardestHeadline(disciplines: number, year: number, voice: Voice): string {
  if (disciplines >= 3) return `${voice.Your} ${year} triple crown.`;
  if (disciplines === 2)
    return `Double trouble: ${voice.your} hardest ticks across both disciplines.`;
  return `Laser-focused—${voice.your} hardest tick of ${year}.`;
}
