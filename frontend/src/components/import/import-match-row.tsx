"use client";

import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useState } from "react";

import { BrokenChip } from "@/components/climbing/broken-chip";
import { DisciplineChip } from "@/components/climbing/discipline-chip";
import { Grade } from "@/components/climbing/grade";
import { GradeLabel } from "@/components/climbing/grade-label";
import { cardClass } from "@/components/ui/card";
import { formatCount } from "@/lib/format";
import {
  brokenClimbImportReason,
  foldClimbName,
  type ManualChoice,
  type ResolvedRow,
  type ResolvedState,
} from "@/lib/import-matching";
import type { ClimbCandidate } from "@/spa/lib/action-contracts";

import { TEXT_BUTTON_CLASS } from "./text-button";

/** Where the climb-name lookup stands — the step renders its list only once
 * every name has been asked about. */
const STATE_CLASS: Record<ResolvedState, string> = {
  attention: "text-danger",
  review: "text-warning",
  broken: "text-danger",
  matched: "text-success-soft-foreground",
  picked: "text-success-soft-foreground",
  skipped: "text-muted",
};

/** Rows listed per "show more" — the list is scanned, not paged, so this only
 * keeps a 5,000-row file from mounting 5,000 rows at once. */

function stateLabel(resolved: ResolvedRow): string {
  switch (resolved.state) {
    case "attention":
      return resolved.match.kind === "none" ? "Not found" : "Needs a pick";
    case "broken":
      return "Can't import";
    case "review":
      return "Check";
    case "matched":
      return "Matched";
    case "picked":
      return "Picked";
    case "skipped":
      return "Skipped";
    default:
      // A new ResolvedState fails here at compile time.
      return resolved.state satisfies never;
  }
}

/** The climbs "Change" offers before falling back to a search. */
function candidatesFor(resolved: ResolvedRow): ClimbCandidate[] {
  const { match, climb } = resolved;
  const known =
    match.kind === "exact"
      ? [match.climb]
      : match.kind === "inferred"
        ? [match.climb, ...match.alternatives]
        : match.kind === "ambiguous"
          ? match.pool
          : [];
  if (climb && !known.some((c) => c.id === climb.id)) return [climb, ...known];
  return known;
}

/** The ancestors nearest the climb, root-first. The continent and country
 * are what a full path leads with, and on a phone they are all that fits;
 * they are also the part that never tells two same-named climbs apart. */
function nearestAncestors(climb: ClimbCandidate, depth = 3): string {
  return climb.ancestors
    .slice(-depth)
    .map((area) => area.name)
    .join(" / ");
}

/** Where a climb is, as the rows below show it: its own area first, then
 * the nearest ancestors underneath, wrapping rather than truncating. The
 * climb's name is shown only when it differs from the CSV's, since every
 * candidate for a row shares that name. */
function ClimbPlace({ climb, rowClimbName }: { climb: ClimbCandidate; rowClimbName: string }) {
  const showName = foldClimbName(climb.name) !== foldClimbName(rowClimbName);
  return (
    <span className="min-w-0 wrap-break-word">
      {showName && <span className="block text-sm text-foreground">{climb.name}</span>}
      <span className="block text-sm text-foreground">{climb.areaName}</span>
      {climb.ancestors.length > 0 && (
        <span className="block text-xs text-muted">{nearestAncestors(climb)}</span>
      )}
    </span>
  );
}

function CandidateRow({
  climb,
  rowClimbName,
  current,
  onPick,
}: {
  climb: ClimbCandidate;
  rowClimbName: string;
  current: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={current}
      className={clsx(
        "flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-left transition-colors hover:bg-surface/60 focus-visible:status-focused",
        current && "bg-surface",
      )}
    >
      <ClimbPlace climb={climb} rowClimbName={rowClimbName} />
      <span className="flex shrink-0 items-center gap-2">
        <span className="hidden text-xs text-muted sm:inline">
          {formatCount(climb.sendCount, "ascent")}
        </span>
        {climb.brokenOn && <BrokenChip brokenOn={climb.brokenOn} />}
        <DisciplineChip type={climb.type} />
        <Grade>
          <GradeLabel type={climb.type} grade={climb.grade} />
        </Grade>
        {current && (
          <span className="text-xs font-medium text-success-soft-foreground">Current</span>
        )}
      </span>
    </button>
  );
}

function CandidateList({
  candidates,
  rowClimbName,
  currentId,
  onPick,
}: {
  candidates: ClimbCandidate[];
  rowClimbName: string;
  currentId: number | null;
  onPick: (climb: ClimbCandidate) => void;
}) {
  return (
    <div className="flex max-h-80 flex-col divide-y divide-separator overflow-y-auto rounded-panel border border-border">
      {candidates.map((climb) => (
        <CandidateRow
          key={climb.id}
          climb={climb}
          rowClimbName={rowClimbName}
          current={climb.id === currentId}
          onPick={() => onPick(climb)}
        />
      ))}
    </div>
  );
}

/** The chosen climb, the way a send row will show it. */
function ClimbLine({ climb, rowClimbName }: { climb: ClimbCandidate; rowClimbName: string }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${cardClass("sm", "inset")}`}>
      <ClimbPlace climb={climb} rowClimbName={rowClimbName} />
      <span className="flex shrink-0 items-center gap-2">
        {climb.brokenOn && <BrokenChip brokenOn={climb.brokenOn} />}
        <DisciplineChip type={climb.type} />
        <Grade>
          <GradeLabel type={climb.type} grade={climb.grade} />
        </Grade>
      </span>
    </div>
  );
}

function AmbiguousCandidates({
  match,
  rowClimbName,
  onPick,
  showPool,
  onTogglePool,
}: {
  match: Extract<ResolvedRow["match"], { kind: "ambiguous" }>;
  rowClimbName: string;
  onPick: (climb: ClimbCandidate) => void;
  showPool: boolean;
  onTogglePool: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted">
        {match.conflict
          ? `${match.conflict}.`
          : `${match.total === 1 ? "1 climb has this name" : `${match.total} climbs share this name`}${
              match.narrowedBy
                ? `, narrowed by ${match.narrowedBy} to ${match.candidates.length}`
                : ""
            }.`}
        {match.truncated &&
          ` Only the ${match.pool.length} most climbed are listed; search if yours isn't among them.`}
      </p>
      <CandidateList
        candidates={showPool ? match.pool : match.candidates}
        rowClimbName={rowClimbName}
        currentId={null}
        onPick={onPick}
      />
      {match.pool.length > match.candidates.length && (
        <button
          type="button"
          onClick={onTogglePool}
          className={`self-start text-xs text-muted ${TEXT_BUTTON_CLASS}`}
        >
          {showPool ? "Show likely matches only" : `Show all ${match.pool.length} with this name`}
        </button>
      )}
    </div>
  );
}

function MatchExplanation({
  resolved,
  duplicateOf,
}: {
  resolved: ResolvedRow;
  duplicateOf: number | null;
}) {
  const { state, match } = resolved;
  return (
    <>
      {state === "review" && match.kind === "inferred" && (
        <p className="text-xs text-muted">
          Chosen from {formatCount(match.alternatives.length + 1, "climb")} with this name:{" "}
          {match.reason}.
        </p>
      )}
      {state === "review" && match.kind === "exact" && match.notes.length > 0 && (
        <p className="text-xs text-muted">{match.notes.join(" · ")}</p>
      )}
      {duplicateOf != null && (
        <p className="text-xs text-warning">
          Same climb as row {duplicateOf + 1}. Only one will import.
        </p>
      )}
    </>
  );
}

export function MatchRow({
  resolved,
  duplicateOf,
  onChoose,
  onSearch,
}: {
  resolved: ResolvedRow;
  /** The earlier row that already resolved to this row's climb, if any. */
  duplicateOf: number | null;
  onChoose: (choice: ManualChoice | null) => void;
  onSearch: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [showPool, setShowPool] = useState(false);
  const { row, match, state, climb } = resolved;
  const candidates = candidatesFor(resolved);

  const facts = [
    row.gradeText ?? row.postedGradeText,
    row.dateSent,
    row.areaName,
    // A path hint is split leaf-first; two segments place the climb well
    // enough for a one-line summary.
    ...row.areaHints.slice(0, 2),
  ].filter((fact): fact is string => Boolean(fact));

  const pick = (chosen: ClimbCandidate) => {
    onChoose({ kind: "pick", climb: chosen });
    setExpanded(false);
  };

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex items-start justify-between gap-3">
        {/* Wraps like the candidates below: the name and facts are what
         * tell two same-named climbs apart, so they can't be cut off. */}
        <div className="min-w-0">
          <p className="flex flex-wrap items-baseline gap-x-1 text-sm font-medium text-foreground">
            <span className="min-w-0 wrap-break-word">{row.climbName}</span>
            <span className="shrink-0 text-xs font-normal text-muted tabular-nums">
              Row {row.rowIndex + 1}
            </span>
          </p>
          {facts.length > 0 && (
            <p className="min-w-0 text-xs wrap-break-word text-muted">{facts.join(" · ")}</p>
          )}
        </div>
        <span className={clsx("shrink-0 text-xs font-medium", STATE_CLASS[state])}>
          {stateLabel(resolved)}
        </span>
      </div>

      {climb && (
        <>
          <ClimbLine climb={climb} rowClimbName={row.climbName} />
          <MatchExplanation resolved={resolved} duplicateOf={duplicateOf} />
          {expanded && (
            <div className="flex flex-col gap-2">
              {candidates.length > 1 && (
                <CandidateList
                  candidates={candidates}
                  rowClimbName={row.climbName}
                  currentId={climb.id}
                  onPick={pick}
                />
              )}
              <div>
                <Button size="sm" variant="ghost" onPress={onSearch}>
                  Search for a different climb
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {state === "attention" && match.kind === "ambiguous" && (
        <AmbiguousCandidates
          showPool={showPool}
          onTogglePool={() => setShowPool((v) => !v)}
          match={match}
          rowClimbName={row.climbName}
          onPick={pick}
        />
      )}

      {/* Terminal: `broken` is never `attention`, so the blocks below stay
       * silent for it and there is exactly one explanation on screen. */}
      {state === "broken" && resolved.brokenBy && (
        <div className="flex flex-col gap-2">
          <ClimbLine climb={resolved.brokenBy.climb} rowClimbName={row.climbName} />
          <p className="text-xs text-muted">
            {brokenClimbImportReason(resolved.brokenBy.brokenOn, row.dateSent)}, so it can&rsquo;t
            be imported.
          </p>
        </div>
      )}

      {state === "attention" && match.kind === "none" && (
        <p className="text-xs text-muted">
          No climb named “{row.climbName}” in betabook. Search under a different spelling, or skip
          the row.
        </p>
      )}

      {state === "skipped" && <p className="text-xs text-muted">This row will be skipped.</p>}

      <div className="flex flex-wrap gap-2">
        {state === "skipped" ? (
          <Button size="sm" variant="ghost" onPress={() => onChoose(null)}>
            Undo skip
          </Button>
        ) : (
          <>
            {climb ? (
              <Button
                size="sm"
                variant="ghost"
                onPress={() => (candidates.length > 1 ? setExpanded((v) => !v) : onSearch())}
              >
                {expanded ? "Keep this one" : "Change"}
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onPress={onSearch}>
                Search
              </Button>
            )}
            <Button size="sm" variant="ghost" onPress={() => onChoose({ kind: "skip" })}>
              Skip row
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

/** The wizard's match step: each valid row against the climbs sharing its
 * name, grouped by how it resolved, with the tools to fix the rest (pick a
 * candidate, search, skip). "Your areas" resolves whole groups of ties at
 * once. */
