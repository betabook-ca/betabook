"use client";

import { useRef, useState } from "react";

import type { GradePreferences, ImportGradePreference } from "@/lib/grades";
import {
  areaLookupsNeeded,
  distinctClimbNames,
  matchRows,
  buildLooseIndex,
  looseLookupNames,
  looseLookupsNeeded,
  mergeCandidates,
  resolveRows,
  summarizeResolved,
  type CandidateIndex,
  type PreferredArea,
} from "@/lib/import-matching";
import { RESOLVE_BATCH_SIZE } from "@/lib/sends";
import type { NormalizedImportRow } from "@/lib/sends-import";
import type { ClimbCandidate } from "@/spa/lib/action-contracts";
import { resolveImportClimbs, resolveImportClimbsInAreas } from "@/spa/lib/actions-client";

import { defaultFilter, type Filter, type LookupStatus } from "./import-match-step";

export function useImportLookup(
  captureView: () => () => boolean,
  preferredAreas: PreferredArea[],
  prefs: GradePreferences,
) {
  const [candidateIndex, setCandidateIndex] = useState<CandidateIndex | null>(null);
  const [looseIndex, setLooseIndex] = useState<CandidateIndex>(new Map());
  const [lookup, setLookup] = useState<LookupStatus>({ phase: "done" });
  const lookupRunRef = useRef(0);
  const [matchFilter, setMatchFilter] = useState<Filter | null>(null);
  /** Batch name lookups, then recover capped matches through name-and-area lookups.
   * Superseded runs cannot update state; scale is explicit for same-tick uploads. */
  async function runLookup(valid: NormalizedImportRow[], scale: ImportGradePreference) {
    lookupRunRef.current += 1;
    const run = lookupRunRef.current;
    const isCurrent = captureView();
    const chunk = <T>(items: T[]): T[][] =>
      Array.from({ length: Math.ceil(items.length / RESOLVE_BATCH_SIZE) }, (_, i) =>
        items.slice(i * RESOLVE_BATCH_SIZE, (i + 1) * RESOLVE_BATCH_SIZE),
      );
    setCandidateIndex(null);
    setLooseIndex(new Map());
    setMatchFilter(null);

    const nameChunks = chunk(distinctClimbNames(valid));
    let done = 0;
    let total = nameChunks.length;
    setLookup({ phase: "loading", done, total });

    let index: CandidateIndex = new Map();
    const request = async (
      call: () => Promise<{ ok: true; value: ClimbCandidate[] } | { ok: false; error: string }>,
      collect?: (found: ClimbCandidate[]) => void,
    ): Promise<boolean> => {
      const result = await call().catch(
        () => ({ ok: false, error: "The lookup request failed" }) as const,
      );
      if (!isCurrent() || lookupRunRef.current !== run) return false;
      if (!result.ok) {
        setLookup({ phase: "failed", error: result.error });
        return false;
      }
      if (collect) collect(result.value);
      else index = mergeCandidates(index, result.value);
      done += 1;
      setLookup({ phase: "loading", done, total });
      return true;
    };

    for (const names of nameChunks) {
      if (!(await request(() => resolveImportClimbs(names)))) return;
    }

    const pairChunks = chunk(areaLookupsNeeded(valid, index));
    total += pairChunks.length;
    for (const pairs of pairChunks) {
      if (!(await request(() => resolveImportClimbsInAreas(pairs)))) return;
    }

    // The lookup stays the indexed name query; matching decides what to trust.
    const lookups = looseLookupsNeeded(valid, index);
    const variantChunks = chunk(looseLookupNames(lookups));
    total += variantChunks.length;
    const recovered: ClimbCandidate[] = [];
    for (const variants of variantChunks) {
      if (
        !(await request(
          () => resolveImportClimbs(variants),
          (found) => {
            for (const candidate of found) recovered.push(candidate);
          },
        ))
      )
        return;
    }
    const loose = buildLooseIndex(lookups, recovered);

    setCandidateIndex(index);
    setLooseIndex(loose);
    const summary = summarizeResolved(
      resolveRows(
        valid,
        matchRows(valid, index, { gradeScale: scale, preferredAreas, looseIndex: loose, prefs }),
        new Map(),
      ),
    );
    setMatchFilter(defaultFilter(summary));
    setLookup({ phase: "done" });
  }

  function cancelLookup() {
    lookupRunRef.current += 1;
  }
  return {
    candidateIndex,
    looseIndex,
    lookup,
    matchFilter,
    setMatchFilter,
    runLookup,
    cancelLookup,
  };
}
