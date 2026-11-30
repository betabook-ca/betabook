"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { GoalPage } from "@/lib/goals";

function mergeGoals(current: GoalPage, next: GoalPage) {
  if (next.hasMore && next.goals.length === 0) throw new Error("Goal page did not advance");
  const goals = new Map(current.goals.map((goal) => [goal.id, goal]));
  for (const goal of next.goals) goals.set(goal.id, goal);
  return { ...next, goals: [...goals.values()] };
}

/** Preserve the selected year and loaded depth when server data is refreshed. */
export function useGoalPages(
  initial: GoalPage,
  today: string,
  fetchPage: (year: number, offset: number, signal: AbortSignal) => Promise<GoalPage>,
) {
  const [state, setState] = useState(() => ({
    page: initial,
    nextOffset: initial.goals.length,
    year: initial.summary?.year ?? Number(today.slice(0, 4)),
    /** The year a whole-list request is in flight for; the rows still belong to `year`. */
    pendingYear: null as number | null,
    loading: false,
    moreFailed: false,
    error: "",
  }));
  const source = useRef(initial);
  const request = useRef<AbortController | null>(null);
  const retryYear = useRef<number | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function load(year: number, append: boolean, serverPage?: GoalPage) {
    if (append && request.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    retryYear.current = null;
    const previous = state;
    setState((value) => ({
      ...value,
      pendingYear: append ? value.pendingYear : year,
      loading: true,
      moreFailed: false,
      error: "",
    }));
    let authoritative: GoalPage | undefined;
    try {
      const offset = append ? previous.nextOffset : 0;
      let page =
        serverPage?.summary?.year === year
          ? serverPage
          : await fetchPage(year, offset, controller.signal);
      if (controller.signal.aborted) return;
      authoritative = page;
      let nextOffset = offset + page.goals.length;
      if (append) {
        page = mergeGoals(previous.page, page);
      }
      if (serverPage) {
        while (page.hasMore && nextOffset < previous.nextOffset) {
          const tail = await fetchPage(year, nextOffset, controller.signal);
          if (controller.signal.aborted) return;
          nextOffset += tail.goals.length;
          page = mergeGoals(page, tail);
        }
      }
      setState({
        page,
        nextOffset,
        year,
        pendingYear: null,
        loading: false,
        moreFailed: false,
        error: "",
      });
    } catch {
      if (controller.signal.aborted) return;
      if (!append) retryYear.current = year;
      setState((value) => ({
        ...value,
        ...(serverPage
          ? {
              nextOffset: authoritative?.goals.length ?? 0,
              page: authoritative ?? { goals: [], hasMore: false, total: 0, years: initial.years },
            }
          : {}),
        pendingYear: null,
        loading: false,
        moreFailed: append,
        error: append ? "" : "Couldn't refresh goals. Try again.",
      }));
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  const reload = useEffectEvent((serverPage: GoalPage) => load(state.year, false, serverPage));
  useEffect(() => {
    if (source.current === initial) return;
    source.current = initial;
    void reload(initial);
  }, [initial]);
  return {
    ...state,
    changeYear: (value: string) => load(Number(value), false),
    more: () => load(state.year, true),
    retry: () => load(retryYear.current ?? state.year, false),
  };
}
