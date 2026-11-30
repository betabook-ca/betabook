"use client";

import { Checkbox, Input, TextField } from "@heroui/react";
import { useState } from "react";

import { useGradePreferences } from "@/components/climbing/grade-preferences";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { FIELD_HEIGHT_CLASS } from "@/components/ui/field";
import { OptionSelect } from "@/components/ui/option-select";
import type { GoalInput } from "@/lib/goals";
import { gradeOptionValue, gradeOptions, type ClimbType } from "@/lib/grades";

import type { GoalDraft } from "./goal-form";
type Goal = GoalInput["kind"];
const SENTENCE_GROUP_CLASS = "inline-flex max-w-full items-center gap-1";
const SENTENCE_SHORT_FIELD = "w-20 max-w-full min-w-0";
const SENTENCE_SELECT_TEXT_CLASS = "[&_[data-slot=select-value]]:text-sm! [&_button]:text-sm";
function sentenceTimeframeWidth(timeframe: string) {
  return timeframe === "custom" ? "w-52 max-w-full shrink-0" : "w-40 shrink-0";
}
function timeframeOptions(
  goal: GoalInput["kind"],
  recurring: boolean,
): { value: GoalInput["timeframe"]; label: string }[] {
  const options: { value: GoalInput["timeframe"]; label: string }[] = [
    { value: "week", label: recurring ? "every week" : "this week" },
    { value: "month", label: recurring ? "every month" : "this month" },
    { value: "year", label: recurring ? "every year" : "this year" },
  ];
  if (!recurring) options.push({ value: "custom", label: "Custom date range" });
  return options.filter((option) => goal !== "training" || option.value !== "year");
}

export function GoalTargetFields({
  goal,
  isClimbing,
  discipline,
  amount,
  setAmount,
  grade,
  setGrade,
  gradeMatch,
  setGradeMatch,
}: {
  goal: Goal;
  isClimbing: boolean;
  discipline: ClimbType;
  amount: string;
  setAmount: (value: string) => void;
  grade: string;
  setGrade: (value: string) => void;
  gradeMatch: "exact" | "at-least";
  setGradeMatch: (value: "exact" | "at-least") => void;
}) {
  const prefs = useGradePreferences();
  const gradeChoices = gradeOptions(discipline, prefs);
  const selectedGrade =
    grade === "any" ? grade : gradeOptionValue(discipline, Number(grade), prefs);
  const unit =
    goal === "training"
      ? "Number of training sessions"
      : goal === "days"
        ? "Climbing days"
        : isClimbing
          ? "Number of climbs"
          : "Number of areas";

  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-4 text-sm">
      {goal !== "grade" && (
        <div className={SENTENCE_GROUP_CLASS}>
          <span className="whitespace-nowrap">
            {goal === "training"
              ? "Train"
              : goal === "days"
                ? "Climb on"
                : goal === "new-areas"
                  ? "Visit"
                  : "Send"}
          </span>
          <TextField
            value={amount}
            onChange={setAmount}
            className={SENTENCE_SHORT_FIELD}
            isRequired
          >
            <Input
              aria-label={unit}
              type="number"
              min={1}
              max={1000}
              step={1}
              className={`${FIELD_HEIGHT_CLASS} text-sm!`}
            />
          </TextField>
        </div>
      )}
      {isClimbing ? (
        <div className={SENTENCE_GROUP_CLASS}>
          <span className="whitespace-nowrap">
            {goal === "volume" ? "climbs at" : "Send my first"}
          </span>
          <OptionSelect
            ariaLabel="Grade"
            value={selectedGrade}
            onChange={setGrade}
            options={
              goal === "grade" ? gradeChoices : [{ value: "any", label: "Any" }, ...gradeChoices]
            }
            className={`${discipline === "boulder" ? "w-20" : "w-24"} min-w-0 shrink-0 ${SENTENCE_SELECT_TEXT_CLASS}`}
          />
          {goal === "volume" && grade !== "any" && (
            <Checkbox
              isSelected={gradeMatch === "at-least"}
              onChange={(checked) => setGradeMatch(checked ? "at-least" : "exact")}
            >
              <Checkbox.Content className="flex items-center gap-1">
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <span className="text-sm whitespace-nowrap">or harder</span>
              </Checkbox.Content>
            </Checkbox>
          )}
        </div>
      ) : (
        <span className="whitespace-nowrap">
          {goal === "training"
            ? amount === "1"
              ? "time"
              : "times"
            : goal === "days"
              ? amount === "1"
                ? "day"
                : "days"
              : amount === "1"
                ? "new area"
                : "new areas"}
        </span>
      )}
    </div>
  );
}

export function useGoalSchedule(
  initial: GoalDraft,
  goal: Goal,
  initialStartDate: string | undefined,
  today: string,
) {
  const [period, setPeriod] = useState<GoalInput["timeframe"]>(
    initial.category === "training" && initial.period === "year" ? "custom" : initial.period,
  );
  const [startDate, setStartDate] = useState(initial.startDate ?? initialStartDate ?? today);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [hasEndDate, setHasEndDate] = useState(Boolean(initial.recurringEndDate));
  const [recurringEndDate, setRecurringEndDate] = useState(initial.recurringEndDate ?? "");
  const initialCadence = initial.repeat;
  const [recurring, setRecurring] = useState(initialCadence !== "none");
  const [cadence, setCadence] = useState<Exclude<GoalInput["repeat"], "none">>(
    initialCadence === "none" ? "month" : initialCadence,
  );
  const repeat: GoalDraft["repeat"] = goal === "grade" || !recurring ? "none" : cadence;
  const selectedRecurringEndDate = repeat !== "none" && hasEndDate ? recurringEndDate : null;
  const invalidRecurringEnd =
    selectedRecurringEndDate !== null &&
    (!selectedRecurringEndDate || selectedRecurringEndDate < today);
  function toggleRecurring(selected: boolean) {
    if (selected && period !== "custom") setCadence(period);
    setRecurring(selected);
  }
  return {
    period,
    setPeriod,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    hasEndDate,
    setHasEndDate,
    recurringEndDate,
    setRecurringEndDate,
    setRecurring,
    repeat,
    setCadence,
    selectedRecurringEndDate,
    invalidRecurringEnd,
    toggleRecurring,
  };
}

export function GoalDateFields({
  schedule,
  endDateError,
  clearError,
}: {
  schedule: ReturnType<typeof useGoalSchedule>;
  endDateError: string | null;
  clearError: () => void;
}) {
  const {
    period,
    repeat,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    hasEndDate,
    setHasEndDate,
    recurringEndDate,
    setRecurringEndDate,
  } = schedule;
  return (
    <>
      {period === "custom" && repeat === "none" && (
        <div className="flex flex-wrap items-center gap-x-1 gap-y-4 text-sm [&_.label]:sr-only">
          <div className={SENTENCE_GROUP_CLASS}>
            <span>between</span>
            <DatePickerField label="Start date" value={startDate} onChange={setStartDate} />
          </div>
          <div className={SENTENCE_GROUP_CLASS}>
            <span>and</span>
            <DatePickerField
              label="End date"
              value={endDate}
              onChange={(value) => {
                setEndDate(value);
                clearError();
              }}
              error={endDateError}
            />
          </div>
        </div>
      )}
      {repeat !== "none" && (
        <div className="flex min-h-10 flex-wrap items-center gap-x-1 gap-y-4 text-sm">
          <span>until</span>
          <OptionSelect
            ariaLabel="Recurrence end"
            value={hasEndDate ? "date" : "none"}
            options={[
              { value: "none", label: "No end date" },
              { value: "date", label: "Custom date" },
            ]}
            className={`w-40 ${SENTENCE_SELECT_TEXT_CLASS}`}
            onChange={(value) => {
              setHasEndDate(value === "date");
              clearError();
            }}
          />
          {hasEndDate && (
            <span className="[&_.label]:sr-only">
              <DatePickerField
                label="End date"
                value={recurringEndDate}
                onChange={(value) => {
                  setRecurringEndDate(value);
                  clearError();
                }}
                error={endDateError}
              />
            </span>
          )}
        </div>
      )}
    </>
  );
}

export function GoalTimeframeField({
  goal,
  schedule,
  clearError,
}: {
  goal: Goal;
  schedule: ReturnType<typeof useGoalSchedule>;
  clearError: () => void;
}) {
  const { period, repeat, setPeriod, setCadence } = schedule;
  return (
    <div className="flex max-w-full items-center gap-1 text-sm">
      {period !== "custom" && repeat === "none" && <span className="shrink-0">by the end of</span>}
      <OptionSelect<GoalInput["timeframe"]>
        ariaLabel="Timeframe"
        value={repeat === "none" ? period : repeat}
        onChange={(value) => {
          if (repeat === "none") setPeriod(value);
          else if (value !== "custom") {
            setCadence(value);
            setPeriod(value);
          }
          clearError();
        }}
        className={`${sentenceTimeframeWidth(repeat === "none" ? period : repeat)} ${SENTENCE_SELECT_TEXT_CLASS}`}
        options={timeframeOptions(goal, repeat !== "none")}
      />
    </div>
  );
}
