"use client";

import { Button, Menu, useOverlayState } from "@heroui/react";
import { CirclePlus, MoreHorizontal } from "lucide-react";
import { useState } from "react";

import { useGradePreferences } from "@/components/climbing/grade-preferences";
import { ActionsMenu } from "@/components/ui/actions-menu";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { FIELD_WIDTH_CLASS } from "@/components/ui/field";
import { InlineAlert } from "@/components/ui/inline-alert";
import { ListRow } from "@/components/ui/list-row";
import { LoadMoreButton } from "@/components/ui/load-more-button";
import { OptionSelect } from "@/components/ui/option-select";
import { ResponsiveDialog } from "@/components/ui/responsive-dialog";
import { SectionNavigation } from "@/components/ui/section-navigation";
import { useDeleteConfirmation } from "@/hooks/use-delete-confirmation";
import { useGoalPages } from "@/hooks/use-goal-pages";
import { useMounted } from "@/hooks/use-mounted";
import { daysBetween } from "@/lib/format-date";
import {
  goalTitle,
  isMissedGoal,
  missedGoalNeedsAction,
  goalWindow,
  MAX_ACTIVE_GOALS,
  type GoalInput,
  type GoalPage,
  type GoalProgress,
  type GoalContribution,
  type GoalHistoryPage,
} from "@/lib/goals";
import {
  saveGoal,
  deleteGoal,
  acknowledgeGoalAchievements,
  archiveGoal,
} from "@/spa/lib/actions-client";
import { fetchApi } from "@/spa/lib/api";

import {
  GoalCompletionNotice,
  goalCompletionKey,
  hasSeenGoalCompletion,
} from "./goal-completion-notice";
import { GoalForm, type GoalDraft } from "./goal-form";
import { GoalItems } from "./goal-items";
import { GoalRecurringHistory } from "./goal-recurring-history";
import { GoalRowTitle } from "./goal-row-title";
import { GoalSection } from "./goal-section";

type GoalEditor =
  | { kind: "create" }
  | { kind: "edit"; goal: GoalProgress }
  | { kind: "retry"; goalId: number; draft: GoalDraft };

function draftFor(goal: GoalProgress): GoalDraft {
  return {
    category:
      goal.kind === "training"
        ? "training"
        : goal.kind === "days" || goal.kind === "new-areas"
          ? "explore"
          : "climbing",
    goal: goal.kind,
    discipline: goal.discipline ?? "boulder",
    gradeMatch: goal.gradeMatch ?? "exact",
    tags: goal.tags ?? [],
    grade: goal.grade === null ? "any" : String(goal.grade),
    amount: String(goal.target),
    period: goal.timeframe,
    startDate: goal.startDate,
    endDate: goal.endDate,
    repeat: goal.repeat,
    recurringEndDate: goal.recurringEndDate ?? null,
  };
}

function goalInput(draft: GoalDraft, editing: GoalProgress | null, timezone: string): GoalInput {
  const climbing = draft.goal === "volume" || draft.goal === "grade";
  return {
    kind: draft.goal,
    target: draft.goal === "grade" ? 1 : Number(draft.amount),
    discipline: climbing ? draft.discipline : null,
    grade: climbing && draft.grade !== "any" ? Number(draft.grade) : null,
    gradeMatch: draft.gradeMatch ?? "exact",
    tags: draft.tags ?? [],
    timeframe: draft.period,
    repeat: draft.repeat,
    startDate: draft.startDate,
    endDate: draft.endDate,
    recurringEndDate:
      editing && draft.recurringEndDate === (editing.recurringEndDate ?? null)
        ? undefined
        : (draft.recurringEndDate ?? null),
    timezone: editing?.timezone ?? timezone,
  };
}

function selectableYears(completed: GoalPage, year: number, chosenYear: number) {
  return [...new Set([...(completed.years ?? []), year, chosenYear])].sort((a, b) => b - a);
}

// The preview covers the first page of periods. Refresh its disclosure when a saved
// period changes, including edits that keep the same goal, year and period count.
function historyKey(goalId: number, year: number, history: NonNullable<GoalProgress["recurring"]>) {
  const periods = history.recent.map((p) =>
    [p.repeat, p.periodStart, p.periodEnd, p.target, p.progress, p.completedDate].join("/"),
  );
  return [
    goalId,
    year,
    history.anchorMonth,
    history.nextOffset,
    history.hasMore,
    history.met,
    history.total,
    ...periods,
  ].join("|");
}

function hasGoals(initialActive: GoalPage, initialCompleted: GoalPage, completed: GoalPage) {
  return (
    initialActive.goals.length > 0 ||
    initialCompleted.goals.length > 0 ||
    completed.goals.length > 0 ||
    (completed.years?.length ?? 0) > 1
  );
}

function unseenCompletions(
  mounted: boolean,
  initialCompleted: GoalPage,
  dismissedCompletions: ReadonlySet<string>,
) {
  return mounted
    ? [
        ...new Map(
          (initialCompleted.celebrations ?? []).map((goal) => [goalCompletionKey(goal), goal]),
        ).values(),
      ].filter(
        (goal) =>
          Boolean(goal.completedDate) &&
          !dismissedCompletions.has(goalCompletionKey(goal)) &&
          !hasSeenGoalCompletion(goal),
      )
    : [];
}

function GoalEditorDialog({
  editor,
  today,
  editState,
  pending,
  detailsStep,
  setDetailsStep,
  setPending,
  nextGrades,
  availableTags,
  save,
  onClose,
}: {
  editor: GoalEditor;
  today: string;
  editState: ReturnType<typeof useOverlayState>;
  pending: boolean;
  detailsStep: boolean;
  setDetailsStep: (details: boolean) => void;
  setPending: (pending: boolean) => void;
  nextGrades: Partial<Record<"boulder" | "sport" | "trad", number>> | undefined;
  availableTags: string[] | undefined;
  save: (draft: GoalDraft) => Promise<void>;
  onClose: () => void;
}) {
  const editing = editor.kind === "edit" ? editor.goal : null;
  return (
    <ResponsiveDialog
      state={editState}
      title={editing ? "Edit goal" : "Set goal"}
      hideTitle
      presentation={editor.kind !== "create" || detailsStep ? "fullscreen" : "sheet"}
      isPending={pending}
      onClose={onClose}
    >
      <GoalForm
        key={
          editor.kind === "create"
            ? "create"
            : editor.kind === "retry"
              ? `retry-${editor.goalId}`
              : `edit-${editor.goal.id}`
        }
        mode={editing ? "edit" : "create"}
        initialDraft={
          editing
            ? {
                ...draftFor(editing),
                ...(editing.repeat === "none" && editing.periodEnd < today
                  ? { period: "custom" as const }
                  : {}),
              }
            : editor.kind === "retry"
              ? editor.draft
              : undefined
        }
        today={editing?.today ?? today}
        nextGrades={nextGrades}
        availableTags={availableTags}
        onSave={save}
        onCancel={editState.close}
        onPendingChange={setPending}
        onStepChange={(step) => setDetailsStep(step === "details")}
      />
    </ResponsiveDialog>
  );
}

export function GoalPanel({
  ownerId,
  initialActive,
  initialCompleted,
  timezone,
  today,
  nextGrades,
  availableTags,
  initialView = "active",
  loadPage,
  loadItems,
  loadHistory,
}: {
  ownerId: string;
  initialActive: GoalPage;
  initialCompleted: GoalPage;
  timezone: string;
  today: string;
  initialView?: "active" | "completed";
  loadPage?: (offset: number, year: number) => Promise<GoalPage>;
  loadItems?: (goal: GoalProgress) => Promise<GoalContribution[]>;
  loadHistory?: (goalId: number, offset: number, anchor?: string) => Promise<GoalHistoryPage>;
  nextGrades?: Partial<Record<"boulder" | "sport" | "trad", number>>;
  availableTags?: string[];
}) {
  const mounted = useMounted();
  const prefs = useGradePreferences();
  const [dismissedCompletions, setDismissedCompletions] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"active" | "completed">(initialView);
  const missed = (goal: GoalProgress) => goal.missed ?? isMissedGoal(goal, today);
  const activeCount = initialActive.goals.filter(
    (goal) => !missed(goal) && (goal.repeat !== "none" || !goal.completedDate),
  ).length;
  const needsDecision = (goal: GoalProgress) =>
    goal.needsAction ?? missedGoalNeedsAction(goal, today);
  const showMissedActions = (goal: GoalProgress) => view === "active" && needsDecision(goal);

  const canEditGoal = (goal: GoalProgress) =>
    !goal.archived &&
    (!goal.recurringEndDate || goal.recurringEndDate >= (goal.today ?? today)) &&
    (view === "active" || !missed(goal));
  const [archivingId, setArchivingId] = useState<number | null>(null);
  const [archiveError, setArchiveError] = useState("");
  const [editor, setEditor] = useState<GoalEditor>({ kind: "create" });
  const [detailsStep, setDetailsStep] = useState(false);
  const editing = editor.kind === "edit" ? editor.goal : null;
  const [deleting, setDeleting] = useState<GoalProgress | null>(null);
  const [pending, setPending] = useState(false);
  const editState = useOverlayState();
  const deletion = useDeleteConfirmation(
    async () => (deleting ? deleteGoal(deleting.id) : { ok: true, value: undefined }),
    { onDeleted: () => setDeleting(null), fallback: "Couldn't delete the goal. Try again." },
  );
  const {
    page: completed,
    year,
    pendingYear,
    loading,
    moreFailed,
    error,
    changeYear,
    more,
    retry,
  } = useGoalPages(initialCompleted, today, async (selectedYear, offset, signal) => {
    if (loadPage) return loadPage(offset, selectedYear);
    const page = await fetchApi("/api/users/{id}/goals", {
      path: { id: ownerId },
      query: { view: "completed", offset, year: selectedYear },
      signal,
      sessionEvents: true,
    });
    if (!("goals" in page)) throw new Error("Couldn't load goals.");
    return page;
  });
  async function save(draft: GoalDraft) {
    const input = goalInput(draft, editing, timezone);
    const result =
      editor.kind === "retry"
        ? await saveGoal(null, input, editor.goalId)
        : await saveGoal(editing?.id ?? null, input);
    if (!result.ok) throw new Error(result.error);
    editState.close();
    if (!editing) setView("active");
  }
  function tryAgain(goal: GoalProgress) {
    const draft = draftFor(goal);
    const end = new Date(`${today}T12:00:00Z`);
    end.setUTCDate(end.getUTCDate() + (daysBetween(goal.startDate, goal.endDate) ?? 0));
    const dates = goalWindow(draft.period, today, end.toISOString().slice(0, 10), today);
    setEditor({ kind: "retry", goalId: goal.id, draft: { ...draft, ...dates, repeat: "none" } });
    editState.open();
  }
  async function archive(goal: GoalProgress) {
    if (archivingId !== null) return;
    setArchivingId(goal.id);
    setArchiveError("");
    try {
      const result = await archiveGoal(goal.id);
      if (!result.ok) setArchiveError(result.error);
    } catch {
      setArchiveError("Couldn't archive the goal. Try again.");
    } finally {
      setArchivingId(null);
    }
  }
  function goalActions(goal: GoalProgress) {
    return (
      <ActionsMenu
        ariaLabel={`Actions for ${goalTitle(goal, prefs)}`}
        // A pencil would promise an edit this goal doesn't offer.
        icon={canEditGoal(goal) ? undefined : <MoreHorizontal className="size-4" />}
        onAction={(key) => {
          if (key === "edit") {
            const selected = initialActive.goals.find((item) => item.id === goal.id) ?? goal;
            setEditor({ kind: "edit", goal: selected });
            editState.open();
          } else {
            setDeleting(goal);
            deletion.open();
          }
        }}
      >
        {canEditGoal(goal) && <Menu.Item id="edit">Edit</Menu.Item>}
        <Menu.Item id="delete">Delete</Menu.Item>
      </ActionsMenu>
    );
  }
  const anyGoals = hasGoals(initialActive, initialCompleted, completed);
  const rows = view === "active" ? initialActive.goals : completed.goals;
  const chosenYear = pendingYear ?? year;
  const historyPending = view === "completed" && pendingYear !== null;
  const historyYears = selectableYears(completed, year, chosenYear);
  const newlyCompleted = unseenCompletions(mounted, initialCompleted, dismissedCompletions);
  return (
    <>
      {newlyCompleted.length > 0 && (
        <GoalCompletionNotice
          key={newlyCompleted.map(goalCompletionKey).join("|")}
          goals={newlyCompleted}
          onDismiss={async () => {
            for (let offset = 0; offset < newlyCompleted.length; offset += 200) {
              const result = await acknowledgeGoalAchievements(
                newlyCompleted
                  .slice(offset, offset + 200)
                  .map(({ id, periodStart, repeat }) => ({ id, periodStart, repeat })),
              );
              if (!result.ok) throw new Error(result.error);
            }
            setDismissedCompletions(
              (current) => new Set([...current, ...newlyCompleted.map(goalCompletionKey)]),
            );
          }}
          onView={() => {
            setView("completed");
            const achievementYear = Math.max(
              ...newlyCompleted.map((goal) =>
                Number(
                  (goal.repeat === "none" ? (goal.completedDate ?? today) : goal.periodStart).slice(
                    0,
                    4,
                  ),
                ),
              ),
            );
            if (chosenYear !== achievementYear) void changeYear(String(achievementYear));
          }}
        />
      )}
      <GoalSection
        hasGoals={anyGoals}
        action={
          <Button
            className="min-h-11 gap-2"
            isDisabled={activeCount >= MAX_ACTIVE_GOALS}
            onPress={() => {
              setEditor({ kind: "create" });
              setDetailsStep(false);
              editState.open();
            }}
          >
            <CirclePlus aria-hidden="true" className="size-5" />
            Set goal
          </Button>
        }
        navigation={
          <SectionNavigation
            label="Goal views"
            appearance="pills"
            tabs={[
              {
                id: "active",
                label: `Active (${activeCount}/${MAX_ACTIVE_GOALS})`,
                current: view === "active",
                onSelect: () => setView("active"),
              },
              {
                id: "history",
                label: `History (${completed.total ?? completed.goals.length})`,
                current: view === "completed",
                onSelect: () => setView("completed"),
              },
            ]}
          />
        }
      >
        {view === "completed" && historyYears.length > 1 && (
          <div className="flex justify-end py-3">
            <OptionSelect
              ariaLabel="History year"
              value={String(chosenYear)}
              onChange={(value) => {
                void changeYear(value);
              }}
              className={FIELD_WIDTH_CLASS.short}
              options={historyYears.map((value) => ({
                value: String(value),
                label: String(value),
              }))}
            />
          </div>
        )}
        <div
          className={`divide-y divide-separator transition-opacity ${historyPending ? "opacity-60" : ""}`}
          aria-busy={historyPending}
        >
          {rows.map((goal) => (
            <ListRow
              key={`${goal.id}-${goal.periodStart}`}
              wrapTitle
              fullWidthTags
              density="flush"
              className="items-start"
              title={<GoalRowTitle goal={goal} view={view} today={today} isMissed={missed(goal)} />}
              tags={
                view === "completed" || showMissedActions(goal) ? (
                  <div className="flex w-full min-w-0 flex-col gap-2">
                    {view === "completed" && goal.repeat !== "none" && !goal.completedDate && (
                      <span className="text-xs text-muted">Not met</span>
                    )}
                    {view === "completed" && (
                      <GoalItems ownerId={ownerId} goal={goal} loadItems={loadItems} />
                    )}
                    {showMissedActions(goal) && (
                      <span className="ml-auto flex flex-wrap justify-end gap-2">
                        <Button
                          size="sm"
                          className="text-link"
                          variant="ghost"
                          isDisabled={archivingId === goal.id || activeCount >= MAX_ACTIVE_GOALS}
                          onPress={() => tryAgain(goal)}
                        >
                          Try again
                        </Button>
                        <Button
                          size="sm"
                          className="-mr-3"
                          variant="ghost"
                          isDisabled={archivingId !== null}
                          onPress={() => {
                            void archive(goal);
                          }}
                        >
                          {archivingId === goal.id ? "Archiving…" : "Archive goal"}
                        </Button>
                      </span>
                    )}
                    {view === "completed" && goal.recurring && (
                      <GoalRecurringHistory
                        key={historyKey(goal.id, year, goal.recurring)}
                        ownerId={ownerId}
                        goal={goal}
                        today={today}
                        currentPeriod={initialActive.goals.find(
                          (item) => item.id === goal.id && item.repeat !== "none",
                        )}
                        loadHistory={
                          loadHistory
                            ? (offset, anchor) => loadHistory(goal.id, offset, anchor)
                            : undefined
                        }
                      />
                    )}
                  </div>
                ) : undefined
              }
              actions={goalActions(goal)}
            />
          ))}
        </div>
        {rows.length === 0 && (
          <div className="py-2.5 text-xs font-normal text-muted">
            {view === "completed" ? "No goal history yet." : "No active goals."}
          </div>
        )}
        {view === "completed" && (completed.total ?? 0) > 5 && (
          <p className="pt-2 text-xs text-muted" aria-live="polite">
            Showing {completed.goals.length} of {completed.total}
          </p>
        )}
        {view === "completed" && completed.hasMore && (
          <LoadMoreButton onPress={more} loading={loading} failed={moreFailed} />
        )}
      </GoalSection>
      {archiveError && <InlineAlert>{archiveError}</InlineAlert>}
      {error && (
        <InlineAlert
          action={
            <Button
              size="sm"
              onPress={() => {
                void retry();
              }}
            >
              Retry
            </Button>
          }
        >
          {error}
        </InlineAlert>
      )}
      <GoalEditorDialog
        editor={editor}
        today={today}
        editState={editState}
        pending={pending}
        detailsStep={detailsStep}
        setDetailsStep={setDetailsStep}
        setPending={setPending}
        nextGrades={nextGrades}
        availableTags={availableTags}
        save={save}
        onClose={() => {
          setDetailsStep(false);
          setEditor({ kind: "create" });
        }}
      />
      <ConfirmDeleteDialog
        {...deletion.dialog}
        noun="goal"
        description="Your journal entries will be kept."
      />
    </>
  );
}
