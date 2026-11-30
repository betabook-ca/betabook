import type { AnalyticsSendRow } from "@/lib/analytics-types";
import { daysBetween } from "@/lib/format-date";
import {
  CLIMB_TYPES,
  DEFAULT_GRADE_PREFERENCES,
  gradeArray,
  isClimbType,
  nativeGradeArray,
  type ClimbType,
  type GradePreferences,
} from "@/lib/grades";
import { ascentStyleOn } from "@/lib/sends";

/** Which slice of a climber's log the analytics page is reading — grades
 * only compare within one discipline, so "all" keeps per-discipline
 * groupings for every grade-axis chart while the volume stats merge. */
export type DisciplineScope = ClimbType | "all";

export function parseDisciplineScope(value: string | undefined): DisciplineScope {
  return isClimbType(value) ? value : "all";
}

/** Which discipline an analytics page shows: the requested one when the
 * climber has logged it, otherwise the one with the most climbing, or null
 * with nothing logged. Grades only compare within one discipline, so a page
 * is always scoped to exactly one.
 *
 * Volume, not days. Sessions arrive grouped by (entry_date, climb_type) with a
 * `count`, so counting rows would rank a discipline by how many days it
 * appeared on — opening a trip with one big sport day on Bouldering because
 * two boulder days had one climb each. Sends stand in only when the viewer
 * cannot read the journal. */
export function resolveDisciplineScope({
  rows,
  sessions,
  requested,
}: {
  rows: readonly { climbType: ClimbType }[];
  sessions?: readonly AnalyticsJournalSession[];
  requested: DisciplineScope;
}): { present: ClimbType[]; scope: ClimbType | null } {
  const present = CLIMB_TYPES.filter(
    (type) =>
      rows.some((row) => row.climbType === type) ||
      sessions?.some((entry) => entry.climbType === type),
  );
  const volume = (type: ClimbType) =>
    sessions
      ? sessions
          .filter((entry) => entry.climbType === type)
          .reduce((total, entry) => total + (entry.count ?? 1), 0)
      : rows.filter((row) => row.climbType === type).length;
  const dominant = [...present].sort((a, b) => volume(b) - volume(a))[0];
  const scope = requested !== "all" && present.includes(requested) ? requested : (dominant ?? null);
  return { present, scope };
}

type HardestSend = {
  type: ClimbType;
  grade: number;
  label: string;
  climbId: number;
  climbName: string;
  dateSent: string | null;
};

export type ProgressionPoint = {
  /** YYYY-MM */
  month: string;
  /** Hardest dated send that month (grade ordinal). */
  hardest: number;
  /** Running personal best through that month. */
  best: number;
};

type DisciplineProgression = { type: ClimbType; points: ProgressionPoint[] };

/** One pyramid bar. `range` is the inclusive ordinal span the label covers —
 * one ordinal except where the reader's scale prints two alike (French 2 for
 * 5.1 and 5.2), which fold into one bar; `grade` is the span's top. */
export type PyramidRow = { grade: number; label: string; count: number; range: [number, number] };
/** Rows run hardest → easiest, zeros kept, so the shape reads as the
 * classic send pyramid: thin peak on top, base underneath. */
type DisciplinePyramid = { type: ClimbType; rows: PyramidRow[] };

export type Breakthrough = {
  type: ClimbType;
  grade: number;
  label: string;
  climbId: number;
  climbName: string;
  dateSent: string;
  /** Days since the previous ceiling-raise in this discipline. */
  waitDays: number | null;
};

export type MonthlyVolume = { month: string; sends: number; days: number };
export type StyleRateGradeRow = {
  grade: number;
  label: string;
  /** Inclusive ordinal span the label covers, as on PyramidRow. */
  range: [number, number];
  sends: number;
  flashes: number;
  onsights: number;
  /** Percent of this grade's sends that were flashes. */
  flashRate: number;
  /** Percent of this grade's sends that were onsights. */
  onsightRate: number;
};

export type UserAnalytics = {
  volume: MonthlyVolume[];
  /** Per-grade flash and onsight rates for the rate-by-grade charts. */
  styleRatesByGrade: { type: ClimbType; rows: StyleRateGradeRow[] }[];
  scope: DisciplineScope;
  sendCount: number;
  datelessCount: number;
  dateSpan: [string, string] | null;
  /** Disciplines present in scope, boulder → sport → trad. */
  disciplines: ClimbType[];
  /** Hardest send per discipline present (grades don't compare across). */
  hardest: HardestSend[];
  flashCount: number;
  onsightCount: number;
  /** Hardest flash — only when the scope is one discipline. */
  hardestFlash: HardestSend | null;
  /** Hardest onsight — only when the scope is one discipline. */
  hardestOnsight: HardestSend | null;
  daysOut: number;
  daysPerMonth: number | null;
  bestYear: { year: number; count: number } | null;
  areaCount: number;
  topArea: { id: number; name: string; count: number } | null;
  progression: DisciplineProgression[];
  pyramid: DisciplinePyramid[];
  /** Every send that raised a ceiling, newest first. */
  breakthroughs: Breakthrough[];
  calendarCounts: Record<string, number>;
  calendarYears: number[];
  /** Years with dated sends, ascending. */
  years: number[];
  longestStreak: { days: number; end: string } | null;
  longestLayoff: { days: number; from: string; to: string } | null;
  busiestMonth: { month: string; count: number } | null;
  favoriteWeekday: { weekday: string; count: number } | null;
};

export type AnalyticsJournalSession = {
  entryDate: string;
  climbType: ClimbType | null;
  count?: number;
};

/** Lightweight page metadata; kept separate from chart/stat calculations. */
export function getAnalyticsHistorySummary(
  sends: readonly AnalyticsSendRow[],
  scope: DisciplineScope,
  sessions?: readonly AnalyticsJournalSession[],
) {
  const years = new Set<number>();
  let undatedCount = 0;
  for (const send of sends) {
    if (send.dateSent != null) years.add(Number(send.dateSent.slice(0, 4)));
    else if (scope === "all" || send.climbType === scope) undatedCount += 1;
  }
  // Include session-only years and other disciplines so switching disciplines
  // never silently removes a year from the picker.
  for (const session of sessions ?? []) years.add(Number(session.entryDate.slice(0, 4)));
  return { years: [...years].sort((a, b) => b - a), undatedCount };
}

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;
/** Humanized gap for breakthrough waits and layoffs: "12d", "4 mo", "2.2 yr". */
export function formatDaySpan(days: number): string {
  if (days < 1) return "same day";
  if (days < 45) return `${Math.round(days)}d`;
  if (days < 540) return `${Math.round(days / 30.437)} mo`;
  return `${(days / 365.25).toFixed(1)} yr`;
}

/** Sends of one discipline graded on its scale, each carrying its grade. The
 * one grade source behind every chart here: mixing climbs.grade into any of
 * them inverts a pyramid or strands a breakthrough above the progression
 * line. Generic so a caller's `dateSent` narrowing survives. */
function gradedSends<T extends AnalyticsSendRow>(
  sends: T[],
  type: ClimbType,
): (T & { grade: number })[] {
  const graded: (T & { grade: number })[] = [];
  for (const s of sends) {
    const grade = s.climbType === type ? onNativeScale(s.suggestedGrade, type) : null;
    if (grade != null) graded.push({ ...s, grade });
  }
  return graded;
}

/** `grade` when it is an ordinal on `type`'s native scale, else null. The
 * range rule gradedSends keeps by. */
function onNativeScale(grade: number | null, type: ClimbType): number | null {
  return grade != null && grade >= 0 && grade < nativeGradeArray(type).length ? grade : null;
}

/** One discipline's send pyramid from any slice of a log (all time, or one
 * year's sends): counts per grade from the slice's hardest down to its
 * easiest, zeros kept so the shape is real. */
export function buildPyramid(
  sends: AnalyticsSendRow[],
  type: ClimbType,
  prefs: GradePreferences = DEFAULT_GRADE_PREFERENCES,
): PyramidRow[] {
  const scale = gradeArray(type, prefs);
  const gradeCounts = new Map<number, number>();
  for (const s of gradedSends(sends, type)) {
    gradeCounts.set(s.grade, (gradeCounts.get(s.grade) ?? 0) + 1);
  }
  if (gradeCounts.size === 0) return [];

  const indices = [...gradeCounts.keys()];
  const min = Math.min(...indices);
  const max = Math.max(...indices);
  const rows: PyramidRow[] = [];
  for (let grade = max; grade >= min; grade -= 1) {
    const label = scale[grade];
    const count = gradeCounts.get(grade) ?? 0;
    const last = rows[rows.length - 1];
    if (last && last.label === label) {
      last.count += count;
      last.range[0] = grade;
    } else {
      rows.push({ grade, label, count, range: [grade, grade] });
    }
  }
  return rows;
}

/** Whether a logged date falls inside a fixed window, inclusive at both ends.
 *
 * Deliberately unlike `inSelectedYears` in the one way that matters: an
 * undated row is excluded rather than admitted. An empty year selection means
 * "all years", so a null date belongs there; a trip is a claim about two
 * specific days, and a send with no date cannot be shown to fall between them.
 *
 * Callers filter their rows with this *before* `buildUserAnalytics` and pass no
 * selected years, so every stat below is computed over the window alone. */
export function inDateWindow(date: string | null, from: string, to: string): boolean {
  return date != null && date >= from && date <= to;
}

/** An empty selection is All years, which includes undated rows. */
export function inSelectedYears(date: string | null, selectedYears: readonly number[]): boolean {
  return (
    selectedYears.length === 0 || (date != null && selectedYears.includes(Number(date.slice(0, 4))))
  );
}

function selectedMonthSpan(from: string, to: string, selectedYears: readonly number[]) {
  const [firstYear, firstMonth] = from.split("-").map(Number);
  const [lastYear, lastMonth] = to.split("-").map(Number);
  if (selectedYears.length === 0) return (lastYear - firstYear) * 12 + lastMonth - firstMonth + 1;
  let span = 0;
  for (const year of new Set(selectedYears)) {
    if (year < firstYear || year > lastYear) continue;
    span += (year === lastYear ? lastMonth : 12) - (year === firstYear ? firstMonth : 1) + 1;
  }
  return span;
}

function coversYears(from: string, to: string, selectedYears: readonly number[]) {
  if (selectedYears.length === 0) return true;
  const end = Number(to.slice(0, 4));
  for (let year = Number(from.slice(0, 4)) + 1; year < end; year += 1) {
    if (!selectedYears.includes(year)) return false;
  }
  return true;
}

/** Aggregates one user's full send log into everything the analytics page
 * shows, filtered to `scope` and optionally selected years, with every grade
 * label in the reader's chosen scales. Pure — see user-analytics.test.ts. */
// oxlint-disable-next-line complexity -- one branch per independent stat computed in a single pass
export function buildUserAnalytics(
  allSends: AnalyticsSendRow[],
  scope: DisciplineScope,
  journalSessions?: readonly AnalyticsJournalSession[],
  selectedYears: readonly number[] = [],
  prefs: GradePreferences = DEFAULT_GRADE_PREFERENCES,
): UserAnalytics {
  // A climb moved from ropes to bouldering keeps its sends' stored onsights;
  // they count as the flashes a boulder records them as.
  const sends: AnalyticsSendRow[] = [];
  for (const s of allSends) {
    if ((scope !== "all" && s.climbType !== scope) || !inSelectedYears(s.dateSent, selectedYears))
      continue;
    const ascentStyle = ascentStyleOn(s.ascentStyle, s.climbType);
    sends.push(ascentStyle === s.ascentStyle ? s : { ...s, ascentStyle });
  }
  const periodSessions = journalSessions?.filter((session) =>
    inSelectedYears(session.entryDate, selectedYears),
  );
  const dated = sends
    .filter((s): s is AnalyticsSendRow & { dateSent: string } => s.dateSent != null)
    .sort((a, b) => (a.dateSent < b.dateSent ? -1 : a.dateSent > b.dateSent ? 1 : 0));

  const disciplines = CLIMB_TYPES.filter((d) => sends.some((s) => s.climbType === d));

  // Hardest send per discipline — first (earliest-dated) send at the top grade.
  const hardest: HardestSend[] = [];
  for (const type of disciplines) {
    const scale = gradeArray(type, prefs);
    const graded = gradedSends(sends, type);
    if (graded.length === 0) continue;
    let top = graded[0];
    for (const s of graded.slice(1)) {
      if (s.grade > top.grade) {
        top = s;
      } else if (s.grade === top.grade && s.dateSent != null) {
        if (top.dateSent == null || s.dateSent < top.dateSent) {
          top = s;
        }
      }
    }
    hardest.push({
      type,
      grade: top.grade,
      label: scale[top.grade],
      climbId: top.climbId,
      climbName: top.climbName,
      dateSent: top.dateSent,
    });
  }

  // One pass for both styles: the counts take every send, the hardest only
  // sends on the scope's native scale. `sends` is already the scope's, so
  // only the grade needs checking; under "all" there is no hardest.
  const type = scope === "all" ? null : scope;
  type Top = { send: AnalyticsSendRow; grade: number } | null;
  const counts = { flash: 0, onsight: 0 };
  const tops: Record<"flash" | "onsight", Top> = { flash: null, onsight: null };
  for (const s of sends) {
    const style = s.ascentStyle;
    if (style === "redpoint") continue;
    counts[style] += 1;
    const grade = type && onNativeScale(s.suggestedGrade, type);
    const top = tops[style];
    if (
      grade != null &&
      (top == null ||
        grade > top.grade ||
        (grade === top.grade &&
          s.dateSent != null &&
          (top.send.dateSent == null || s.dateSent < top.send.dateSent)))
    ) {
      tops[style] = { send: s, grade };
    }
  }
  const hardestOf = (top: Top): HardestSend | null =>
    top && type
      ? {
          type,
          grade: top.grade,
          label: gradeArray(type, prefs)[top.grade],
          climbId: top.send.climbId,
          climbName: top.send.climbName,
          dateSent: top.send.dateSent,
        }
      : null;

  const sendsByDay: Record<string, number> = {};
  for (const s of dated) sendsByDay[s.dateSent] = (sendsByDay[s.dateSent] ?? 0) + 1;
  const sendDays = Object.keys(sendsByDay).sort();
  const sessionCounts: Record<string, number> = {};
  if (periodSessions !== undefined) {
    for (const session of periodSessions) {
      if (scope !== "all" && session.climbType !== scope) continue;
      sessionCounts[session.entryDate] =
        (sessionCounts[session.entryDate] ?? 0) + (session.count ?? 1);
    }
  }
  const calendarCounts = periodSessions === undefined ? sendsByDay : sessionCounts;
  const days = Object.keys(calendarCounts).sort();
  const calendarYears = [...new Set(days.map((day) => Number(day.slice(0, 4))))].sort(
    (a, b) => a - b,
  );
  const years = [...new Set(sendDays.map((d) => Number(d.slice(0, 4))))].sort((a, b) => a - b);

  const dateSpan: [string, string] | null =
    sendDays.length > 0 ? [sendDays[0], sendDays[sendDays.length - 1]] : null;

  let daysPerMonth: number | null = null;
  if (days.length > 0) {
    const monthSpan = selectedMonthSpan(days[0], days[days.length - 1], selectedYears);
    daysPerMonth = days.length / monthSpan;
  }

  let longestStreak: UserAnalytics["longestStreak"] = null;
  let longestLayoff: UserAnalytics["longestLayoff"] = null;
  let streak = 1;
  for (let i = 0; i < days.length; i += 1) {
    if (i > 0) {
      const gap = daysBetween(days[i - 1], days[i]) ?? 0;
      streak = gap === 1 ? streak + 1 : 1;
      // A gap of 1 is back-to-back climbing days, not a break — only an
      // actual day off the wall counts, so a climber who never missed a day
      // reports no layoff rather than "1d".
      if (
        gap > 1 &&
        (!longestLayoff || gap > longestLayoff.days) &&
        coversYears(days[i - 1], days[i], selectedYears)
      ) {
        longestLayoff = { days: gap, from: days[i - 1], to: days[i] };
      }
    }
    if (!longestStreak || streak > longestStreak.days) {
      longestStreak = { days: streak, end: days[i] };
    }
  }

  const byYear = new Map<number, number>();
  const byMonth = new Map<string, number>();
  const byWeekday = new Map<number, number>();
  for (const s of dated) {
    const year = Number(s.dateSent.slice(0, 4));
    const month = s.dateSent.slice(0, 7);
    const weekday = new Date(`${s.dateSent}T00:00:00Z`).getUTCDay();
    byYear.set(year, (byYear.get(year) ?? 0) + 1);
    byMonth.set(month, (byMonth.get(month) ?? 0) + 1);
    byWeekday.set(weekday, (byWeekday.get(weekday) ?? 0) + 1);
  }
  const daysByMonth = new Map<string, number>();
  for (const day of days)
    daysByMonth.set(day.slice(0, 7), (daysByMonth.get(day.slice(0, 7)) ?? 0) + 1);
  const activeMonths = [...new Set([...byMonth.keys(), ...daysByMonth.keys()])].sort();
  const volume: MonthlyVolume[] = [];
  if (activeMonths.length) {
    const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1;
    for (
      let m = index(activeMonths[0]);
      m <= index(activeMonths[activeMonths.length - 1]);
      m += 1
    ) {
      const year = Math.floor(m / 12);
      if (selectedYears.length && !selectedYears.includes(year)) continue;
      const month = `${year}-${String((m % 12) + 1).padStart(2, "0")}`;
      volume.push({ month, sends: byMonth.get(month) ?? 0, days: daysByMonth.get(month) ?? 0 });
    }
  }
  const styleRatesByGrade = disciplines.map((type) => {
    const scale = gradeArray(type, prefs);
    // Keyed by label: ordinals the scale prints alike share one row.
    const grades = new Map<string, StyleRateGradeRow>();
    for (const send of gradedSends(sends, type)) {
      const label = scale[send.grade];
      const row = grades.get(label) ?? {
        grade: send.grade,
        label,
        range: [send.grade, send.grade],
        sends: 0,
        flashes: 0,
        onsights: 0,
        flashRate: 0,
        onsightRate: 0,
      };
      row.grade = Math.max(row.grade, send.grade);
      row.range = [Math.min(row.range[0], send.grade), Math.max(row.range[1], send.grade)];
      row.sends += 1;
      if (send.ascentStyle === "flash") row.flashes += 1;
      if (send.ascentStyle === "onsight") row.onsights += 1;
      row.flashRate = (row.flashes / row.sends) * 100;
      row.onsightRate = (row.onsights / row.sends) * 100;
      grades.set(label, row);
    }
    return { type, rows: [...grades.values()].sort((a, b) => a.grade - b.grade) };
  });
  const bestYear = maxEntry(byYear, (year, count) => ({ year, count }));
  const busiestMonth = maxEntry(byMonth, (month, count) => ({ month, count }));
  const favoriteWeekday = maxEntry(byWeekday, (weekday, count) => ({
    weekday: WEEKDAYS[weekday],
    count,
  }));

  // Areas.
  const areaCounts = new Map<number, { id: number; name: string; count: number }>();
  for (const s of sends) {
    const entry = areaCounts.get(s.areaId) ?? { id: s.areaId, name: s.areaName, count: 0 };
    entry.count += 1;
    areaCounts.set(s.areaId, entry);
  }
  let topArea: UserAnalytics["topArea"] = null;
  for (const entry of areaCounts.values()) {
    if (!topArea || entry.count > topArea.count) topArea = entry;
  }

  // Grade-axis charts, one group per discipline.
  const progression: DisciplineProgression[] = [];
  const pyramid: DisciplinePyramid[] = [];
  const breakthroughs: Breakthrough[] = [];
  for (const type of disciplines) {
    const scale = gradeArray(type, prefs);
    // Easiest first inside a day: same-day sends carry no order of their own,
    // so insert order would otherwise pick which ceilings count.
    const graded = gradedSends(dated, type).sort((a, b) =>
      a.dateSent < b.dateSent ? -1 : a.dateSent > b.dateSent ? 1 : a.grade - b.grade,
    );

    const hardestByMonth = new Map<string, number>();
    for (const s of graded) {
      const month = s.dateSent.slice(0, 7);
      hardestByMonth.set(month, Math.max(hardestByMonth.get(month) ?? 0, s.grade));
    }
    const months = [...hardestByMonth.keys()].sort();
    const points: ProgressionPoint[] = [];
    for (const month of months) {
      const monthHardest = hardestByMonth.get(month) ?? 0;
      const prevBest = points.length > 0 ? points[points.length - 1].best : 0;
      points.push({ month, hardest: monthHardest, best: Math.max(prevBest, monthHardest) });
    }
    if (points.length > 0) progression.push({ type, points });

    const rows = buildPyramid(sends, type, prefs);
    if (rows.length > 0) pyramid.push({ type, rows });

    let ceiling = -1;
    let previousDate: string | null = null;
    for (const s of graded) {
      if (s.grade <= ceiling) continue;
      // A ceiling raised within one printed label (5.1 to 5.2 under French
      // 2) is not a breakthrough the reader can see; the ceiling still moves.
      if (ceiling >= 0 && scale[s.grade] === scale[ceiling]) {
        ceiling = s.grade;
        continue;
      }
      breakthroughs.push({
        type,
        grade: s.grade,
        label: scale[s.grade],
        climbId: s.climbId,
        climbName: s.climbName,
        dateSent: s.dateSent,
        waitDays: previousDate == null ? null : daysBetween(previousDate, s.dateSent),
      });
      ceiling = s.grade;
      previousDate = s.dateSent;
    }
  }
  // Hardest first inside a day, or two ceilings raised on one day print
  // easiest on top and read as a step backwards.
  breakthroughs.sort((a, b) =>
    a.dateSent < b.dateSent ? 1 : a.dateSent > b.dateSent ? -1 : b.grade - a.grade,
  );

  return {
    volume,
    styleRatesByGrade,
    scope,
    sendCount: sends.length,
    datelessCount: sends.length - dated.length,
    dateSpan,
    disciplines,
    hardest,
    flashCount: counts.flash,
    onsightCount: counts.onsight,
    hardestFlash: hardestOf(tops.flash),
    hardestOnsight: hardestOf(tops.onsight),
    daysOut: days.length,
    daysPerMonth,
    bestYear,
    areaCount: areaCounts.size,
    topArea,
    progression,
    pyramid,
    breakthroughs,
    calendarCounts,
    calendarYears,
    years,
    longestStreak,
    longestLayoff,
    busiestMonth,
    favoriteWeekday,
  };
}

function maxEntry<K, V>(map: Map<K, number>, make: (key: K, count: number) => V): V | null {
  let best: { key: K; count: number } | null = null;
  for (const [key, count] of map) {
    if (!best || count > best.count) best = { key, count };
  }
  return best ? make(best.key, best.count) : null;
}
