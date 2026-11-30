import type { AnalyticsSendRow } from "@/lib/analytics-types";
import { daysBetween } from "@/lib/format-date";

import type {
  DisciplineScope,
  AnalyticsJournalSession,
  UserAnalytics,
  MonthlyVolume,
} from "./user-analytics";
export function activityCalendar(
  dated: (AnalyticsSendRow & { dateSent: string })[],
  periodSessions: readonly AnalyticsJournalSession[] | undefined,
  scope: DisciplineScope,
) {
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

  return { days, dateSpan, calendarCounts, calendarYears, years };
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

export function activityFrequency(days: string[], selectedYears: readonly number[]) {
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

  return { daysPerMonth, longestStreak, longestLayoff };
}

export function activityVolume(
  dated: (AnalyticsSendRow & { dateSent: string })[],
  days: string[],
  selectedYears: readonly number[],
) {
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

  return { byYear, byMonth, byWeekday, volume };
}
