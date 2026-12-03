"use client";

import { Button, useOverlayState } from "@heroui/react";
import { X } from "lucide-react";
import { useState } from "react";

import { AreaLookup } from "@/components/search/area-lookup";
import { choicePillClass } from "@/components/ui/choice-pill";
import { EmptyState } from "@/components/ui/empty-state";
import { Eyebrow } from "@/components/ui/eyebrow";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ProgressBar } from "@/components/ui/progress-bar";
import { formatCount } from "@/lib/format";
import {
  duplicateClimbRows,
  type ManualChoice,
  type PreferredArea,
  type ResolvedRow,
  type ResolvedState,
  type ResolvedSummary,
} from "@/lib/import-matching";

import { ImportClimbSearchDrawer, type SearchTarget } from "./import-climb-search-drawer";
/** Where the climb-name lookup stands — the step renders its list only once
 * every name has been asked about. */
import { MatchRow } from "./import-match-row";

export type LookupStatus =
  | { phase: "loading"; done: number; total: number }
  | { phase: "done" }
  | { phase: "failed"; error: string };

export type Filter = ResolvedState | "all";

/** The bucket to open on: whatever has work in it. Chosen once, when the
 * lookup finishes, so the list doesn't jump as rows resolve. */
export function defaultFilter(summary: ResolvedSummary): Filter {
  if (summary.attention > 0) return "attention";
  if (summary.review > 0) return "review";
  // Terminal, but still the only thing worth reading when it's all there is.
  return summary.broken > 0 ? "broken" : "all";
}

const FILTERS: { key: Filter; label: string }[] = [
  { key: "attention", label: "Needs attention" },
  { key: "review", label: "Check" },
  { key: "broken", label: "Broken climb" },
  { key: "matched", label: "Matched" },
  { key: "picked", label: "Picked" },
  { key: "skipped", label: "Skipped" },
  { key: "all", label: "All rows" },
];

const PAGE = 50;

export function ImportMatchStep({
  resolved,
  summary,
  lookup,
  onRetryLookup,
  preferredAreas,
  onPreferredAreasChange,
  filter,
  onFilterChange,
  onChoose,
  onChooseMany,
}: {
  resolved: ResolvedRow[] | null;
  summary: ResolvedSummary | null;
  lookup: LookupStatus;
  onRetryLookup: () => void;
  preferredAreas: PreferredArea[];
  onPreferredAreasChange: (areas: PreferredArea[]) => void;
  /** Owned by the wizard, which sets it once per lookup (see defaultFilter)
   * and again when the review step sends the user back to a bucket. */
  filter: Filter | null;
  onFilterChange: (filter: Filter) => void;
  onChoose: (rowIndex: number, choice: ManualChoice | null) => void;
  /** Several choices in one state update, for "Skip all unresolved". */
  onChooseMany: (choices: { rowIndex: number; choice: ManualChoice | null }[]) => void;
}) {
  const duplicates = duplicateClimbRows(resolved ?? []);
  const activeFilter: Filter = filter ?? "all";

  // How far the list is unrolled; switching filters resets it to one page.
  const [unrolled, setUnrolled] = useState<{ filter: Filter; count: number } | null>(null);
  const shown = unrolled?.filter === activeFilter ? unrolled.count : PAGE;

  const searchState = useOverlayState();
  const [searchTarget, setSearchTarget] = useState<SearchTarget | null>(null);

  const visible = resolved
    ? activeFilter === "all"
      ? resolved
      : resolved.filter((r) => r.state === activeFilter)
    : [];

  function openSearch(r: ResolvedRow) {
    setSearchTarget({
      rowIndex: r.row.rowIndex,
      climbName: r.row.climbName,
      areaName: r.row.areaName,
    });
    searchState.open();
  }

  function skipAllUnresolved() {
    onChooseMany(
      (resolved ?? [])
        .filter((r) => r.state === "attention")
        .map((r) => ({ rowIndex: r.row.rowIndex, choice: { kind: "skip" as const } })),
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted">
        Each row is matched to a climb by name. When several climbs share a name, your areas, the
        file&apos;s location columns, and the grade break the tie. Rows that still don&apos;t
        resolve are listed under “Needs attention”, where you can pick a climb, search for one, or
        skip the row.
      </p>

      <section className="flex flex-col gap-2">
        <Eyebrow>Your areas</Eyebrow>
        <p className="text-xs text-muted">
          Areas this log is from. When climbs share a name, the one in these areas is chosen.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {preferredAreas.map((area) => (
            <button
              key={area.id}
              type="button"
              onClick={() => onPreferredAreasChange(preferredAreas.filter((a) => a.id !== area.id))}
              aria-label={`Remove ${area.name}`}
              className={`${choicePillClass(true, "bg-surface text-foreground")} inline-flex items-center gap-1`}
            >
              {area.name}
              <X className="size-3" aria-hidden />
            </button>
          ))}
          <div className="w-full sm:w-64">
            <AreaLookup
              label="Add an area"
              value={null}
              onChange={(area) => {
                if (area && !preferredAreas.some((item) => item.id === Number(area.id)))
                  onPreferredAreasChange([
                    ...preferredAreas,
                    { id: Number(area.id), name: area.name },
                  ]);
              }}
            />
          </div>
        </div>
      </section>

      {lookup.phase === "loading" && (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            Looking up climb names… {lookup.done} / {lookup.total}
          </p>
          <ProgressBar value={lookup.done} max={lookup.total} label="Matching climbs" />
        </div>
      )}

      {lookup.phase === "failed" && (
        <div className="flex flex-col gap-2">
          <InlineAlert>Couldn&apos;t look up climb names: {lookup.error}</InlineAlert>
          <div>
            <Button variant="outline" onPress={onRetryLookup}>
              Try again
            </Button>
          </div>
        </div>
      )}

      {resolved && summary && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter rows">
            {FILTERS.map(({ key, label }) => {
              const count = key === "all" ? resolved.length : summary[key];
              // An empty bucket is hidden, unless it's the one being looked
              // at: the filter must outlive its last row.
              if (count === 0 && key !== "all" && activeFilter !== key) return null;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={activeFilter === key}
                  onClick={() => onFilterChange(key)}
                  className={`${choicePillClass(activeFilter === key, "bg-surface text-foreground")} tabular-nums`}
                >
                  {label} · {count}
                </button>
              );
            })}
          </div>

          {activeFilter === "attention" && summary.attention > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                {formatCount(summary.attention, "row")} still need a climb. Unresolved rows are
                skipped at import.
              </p>
              <Button size="sm" variant="ghost" onPress={skipAllUnresolved}>
                Skip all unresolved
              </Button>
            </div>
          )}

          {visible.length === 0 ? (
            <EmptyState
              message={
                activeFilter === "attention" ? "Nothing needs attention." : "No rows in this group."
              }
            />
          ) : (
            <ul role="list" className="flex flex-col divide-y divide-separator">
              {visible.slice(0, shown).map((r) => (
                <MatchRow
                  key={r.row.rowIndex}
                  resolved={r}
                  duplicateOf={duplicates.get(r.row.rowIndex)?.rowIndex ?? null}
                  onChoose={(choice) => onChoose(r.row.rowIndex, choice)}
                  onSearch={() => openSearch(r)}
                />
              ))}
            </ul>
          )}
          {visible.length > shown && (
            <div className="flex justify-center">
              <Button
                variant="ghost"
                onPress={() => setUnrolled({ filter: activeFilter, count: shown + PAGE })}
              >
                Show {Math.min(PAGE, visible.length - shown)} more
              </Button>
            </div>
          )}
        </>
      )}

      <ImportClimbSearchDrawer
        state={searchState}
        target={searchTarget}
        onPick={(rowIndex, climb) => onChoose(rowIndex, { kind: "pick", climb })}
      />
    </div>
  );
}
