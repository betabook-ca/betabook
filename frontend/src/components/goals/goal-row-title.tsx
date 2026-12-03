"use client";

import { DisciplineChip } from "@/components/climbing/discipline-chip";
import { useGradePreferences } from "@/components/climbing/grade-preferences";
import { AmountMeter } from "@/components/ui/progress-bar";
import {
  goalDateLabel,
  recurringGoalResetLabel,
  recurringGoalEndLabel,
} from "@/lib/goal-date-label";
import { goalTitle, type GoalProgress } from "@/lib/goals";

import { GoalDate } from "./goal-date";

function GoalRowDateStack({
  goal,
  view,
  today,
  isMissed,
  dateLabel,
  longRange,
  mobileLongClimb,
}: {
  goal: GoalProgress;
  view: "active" | "completed";
  today: string;
  isMissed: boolean;
  dateLabel: string;
  longRange: string[] | null;
  mobileLongClimb: boolean;
}) {
  const showPeriod = !(view === "completed" && goal.recurring && goal.repeat !== "none");
  const showReset =
    view === "active" &&
    goal.repeat !== "none" &&
    goal.progress >= goal.target &&
    goal.recurringEndDate !== goal.periodEnd;
  const showEnd = Boolean(goal.recurringEndDate || (view === "active" && goal.repeat !== "none"));
  return (
    <div
      className={`flex shrink-0 flex-col items-end gap-1 text-right ${mobileLongClimb ? "max-[480px]:col-start-2 max-[480px]:row-start-2" : ""}`}
    >
      {showPeriod && (
        <>
          <GoalDate completed={Boolean(goal.completedDate)}>
            {longRange ? (
              <span className="inline-flex flex-col items-end">
                <span className="whitespace-nowrap">{longRange[0]} –</span>
                <span className="whitespace-nowrap">{longRange[1]}</span>
              </span>
            ) : (
              dateLabel
            )}
          </GoalDate>
          {isMissed && <span className="text-xs text-muted">Not met</span>}
        </>
      )}
      {showReset && (
        <span className="text-xs font-normal text-muted">
          {recurringGoalResetLabel(goal, goal.today ?? today)}
        </span>
      )}
      {showEnd && (
        <span className="text-xs font-normal text-muted">
          {goal.recurringEndDate
            ? recurringGoalEndLabel(goal.recurringEndDate, goal.today ?? today)
            : "No end date"}
        </span>
      )}
    </div>
  );
}

export function GoalRowTitle({
  goal,
  view,
  today,
  isMissed,
}: {
  goal: GoalProgress;
  view: "active" | "completed";
  today: string;
  isMissed: boolean;
}) {
  const prefs = useGradePreferences();
  const dateLabel = goalDateLabel(
    {
      ...goal,
      completedDate: view === "completed" || goal.repeat === "none" ? goal.completedDate : null,
    },
    today,
  );
  const longRange =
    dateLabel.length > 22 && dateLabel.includes(" – ") ? dateLabel.split(" – ") : null;
  const mobileLongClimb = Boolean(goal.discipline && longRange);
  const showProgress =
    view === "active" && goal.kind !== "grade" && !(goal.repeat === "none" && goal.completedDate);
  return (
    <div className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_max-content] items-baseline gap-x-2 gap-y-1 text-sm">
      <div
        className={`flex min-w-0 flex-col items-start gap-1 ${mobileLongClimb ? "max-[480px]:contents" : ""}`}
      >
        <div className={`min-w-0 ${mobileLongClimb ? "max-[480px]:col-span-2" : ""}`}>
          <span data-goal-title>{goalTitle(goal, prefs)}</span>
          {goal.discipline && (
            <span className="ml-1 inline-flex align-middle">
              <DisciplineChip type={goal.discipline} />
            </span>
          )}
        </div>
        {showProgress && (
          <div
            className={`flex items-center gap-2 font-normal ${mobileLongClimb ? "max-[480px]:col-start-1 max-[480px]:row-start-2" : ""}`}
          >
            <div className="w-20 md:w-24">
              <AmountMeter
                size="sm"
                value={Math.min(goal.progress, goal.target)}
                max={goal.target}
                label={goalTitle(goal, prefs)}
              />
            </div>
            <span className="text-xs tabular-nums">
              {goal.progress}/{goal.target}
            </span>
          </div>
        )}
      </div>
      <GoalRowDateStack
        goal={goal}
        view={view}
        today={today}
        isMissed={isMissed}
        dateLabel={dateLabel}
        longRange={longRange}
        mobileLongClimb={mobileLongClimb}
      />
    </div>
  );
}
