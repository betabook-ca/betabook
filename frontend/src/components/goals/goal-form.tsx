"use client";

import { Button, Checkbox } from "@heroui/react";
import { ArrowLeft, ArrowRight, ChevronDown, Dumbbell, MapPin, Mountain } from "lucide-react";
import { useId, useRef, useState } from "react";

import {
  DISCIPLINE_CHIP_CLASSNAME,
  DISCIPLINE_LABELS,
} from "@/components/climbing/discipline-chip";
import { TagInput } from "@/components/journal/tag-input";
import { ChoiceCard } from "@/components/ui/choice-card";
import { choicePillClass } from "@/components/ui/choice-pill";
import { InlineAlert } from "@/components/ui/inline-alert";
import { PageTitle } from "@/components/ui/typography";
import { localToday } from "@/lib/format-date";
import {
  END_DATE_MESSAGES,
  END_DATE_MISSING_MESSAGE,
  END_DATE_ORDER_MESSAGE,
  END_DATE_PAST_MESSAGE,
  goalWindow,
  type GoalInput,
} from "@/lib/goals";
import { nativeGradeArray, type ClimbType } from "@/lib/grades";

import {
  GoalDateFields,
  GoalTargetFields,
  GoalTimeframeField,
  useGoalSchedule,
} from "./goal-form-fields";

const NO_GRADE_HISTORY: Partial<Record<ClimbType, number>> = {};
const NO_AVAILABLE_TAGS: string[] = [];

const categories = [
  {
    value: "climbing",
    label: "Climbing goals",
    description: "Build volume or reach a new grade.",
    icon: Mountain,
  },
  {
    value: "training",
    label: "Training",
    description: "Set a session target or a weekly or monthly routine.",
    icon: Dumbbell,
  },
  {
    value: "explore",
    label: "Get out & explore",
    description: "Climb more days or visit more areas.",
    icon: MapPin,
  },
] as const;
type Category = (typeof categories)[number]["value"];
type Goal = GoalInput["kind"];
const goalOptions = {
  climbing: [
    { value: "volume", label: "Send a number of climbs" },
    { value: "grade", label: "Reach a new grade" },
  ],
  training: [{ value: "training", label: "Log training sessions" }],
  explore: [
    { value: "days", label: "Climb on more days" },
    { value: "new-areas", label: "Visit new areas" },
  ],
} satisfies Record<Category, { value: Goal; label: string }[]>;
/** Starting target: a few climbs, or about twice a week for sessions and days out. */
function defaultAmount(category: Category) {
  return category === "climbing" ? "3" : "8";
}
export type GoalDraft = {
  category: Category;
  goal: Goal;
  discipline: ClimbType;
  grade: string;
  gradeMatch?: "exact" | "at-least";
  tags?: string[];
  amount: string;
  period: GoalInput["timeframe"];
  startDate?: string;
  endDate: string;
  repeat: GoalInput["repeat"];
  recurringEndDate?: string | null;
};

function GoalTagDisclosure({
  kind,
  tags,
  availableTags,
  expanded,
  onToggle,
  onChange,
}: {
  kind: "training" | "volume";
  tags: string[];
  availableTags: string[];
  expanded: boolean;
  onToggle: () => void;
  onChange: (tags: string[]) => void;
}) {
  const disclosureRef = useRef<HTMLButtonElement>(null);
  if (availableTags.length === 0 && tags.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <button
        ref={disclosureRef}
        type="button"
        aria-expanded={expanded}
        className="flex min-h-10 cursor-pointer items-center gap-2 text-left text-sm font-medium focus-visible:status-focused"
        onClick={onToggle}
      >
        <span>Tags {tags.length > 0 ? `(${tags.length} active)` : "(optional)"}</span>
        <ChevronDown
          aria-hidden
          className={`size-4 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`}
        />
      </button>
      {expanded && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-4 text-sm">
          <span>Count {kind === "training" ? "sessions" : "climbs"} with all these tags:</span>
          <TagInput
            value={tags}
            onChange={onChange}
            showUsage={false}
            showLabel={false}
            showHelper={false}
            sentenceLayout
            availableTags={availableTags}
            showExamples={false}
            onTagSelected={() => setTimeout(() => disclosureRef.current?.focus(), 0)}
          />
        </div>
      )}
    </div>
  );
}

function submittedTags(goal: Goal, originalGoal: Goal | undefined, tags: string[]) {
  return goal === "training" || goal === "volume" || originalGoal === goal ? tags : [];
}

type GoalFormProps = {
  initialCategory?: Category;
  initialGoal?: Goal;
  initialCustomDate?: boolean;
  initialStartDate?: string;
  initialEndDate?: string;
  /** The fields to start from: the goal being edited, or a draft to
   * create again, such as a missed goal's Try again. */
  initialDraft?: GoalDraft;
  /** `edit` saves changes to an existing goal, and Back closes the form
   * rather than returning to the category step. */
  mode?: "create" | "edit";
  onSave?: (draft: GoalDraft) => void | Promise<void>;
  today?: string;
  onPendingChange?: (pending: boolean) => void;
  onStepChange?: (step: "category" | "details") => void;
  nextGrades?: Partial<Record<ClimbType, number>>;
  availableTags?: string[];
  onCancel?: () => void;
  initialRepeat?: GoalInput["repeat"];
};

function initialGoalDraft(props: GoalFormProps, today: string): GoalDraft {
  if (props.initialDraft) return props.initialDraft;
  const category = props.initialCategory ?? "climbing";
  return {
    category,
    goal: props.initialGoal ?? goalOptions[category][0].value,
    discipline: "boulder",
    grade:
      props.initialGoal === "grade"
        ? nextGrade(props.nextGrades ?? NO_GRADE_HISTORY, "boulder")
        : "any",
    amount: defaultAmount(category),
    period: props.initialCustomDate ? "custom" : "month",
    startDate: props.initialStartDate ?? today,
    endDate: props.initialEndDate ?? goalWindow("month", today, today).endDate,
    repeat: props.initialRepeat ?? "none",
  };
}

function nextGrade(nextGrades: Partial<Record<ClimbType, number>>, discipline: ClimbType) {
  return String(Math.min(nextGrades[discipline] ?? 0, nativeGradeArray(discipline).length - 1));
}

export function GoalForm(props: GoalFormProps) {
  const today = props.today ?? localToday();
  const initial = initialGoalDraft(props, today);
  return (
    <GoalDraftEditor
      {...props}
      today={today}
      initial={initial}
      initialStep={props.initialCategory || props.initialDraft ? "details" : "category"}
      nextGrades={props.nextGrades ?? NO_GRADE_HISTORY}
      availableTags={props.availableTags ?? NO_AVAILABLE_TAGS}
    />
  );
}

function useGoalTags(initial: GoalDraft) {
  const [tags, setTags] = useState(initial.tags ?? []);
  const [tagsExpanded, setTagsExpanded] = useState(Boolean(initial.tags?.length));
  return { tags, setTags, tagsExpanded, setTagsExpanded };
}

function GoalDraftEditor({
  initial,
  today,
  initialStartDate,
  initialStep,
  initialDraft: draft,
  mode,
  onSave,
  onCancel,
  onPendingChange,
  onStepChange,
  nextGrades,
  availableTags,
}: GoalFormProps &
  Required<Pick<GoalFormProps, "nextGrades" | "availableTags">> & {
    initial: GoalDraft;
    initialStep: "category" | "details";
    today: string;
  }) {
  const [category, setCategory] = useState(initial.category);
  const [step, setStep] = useState<"category" | "details">(initialStep);
  const [goal, setGoal] = useState(initial.goal);
  const [discipline, setDiscipline] = useState(initial.discipline);
  const [grade, setGrade] = useState(initial.grade);
  const { tags, setTags, tagsExpanded, setTagsExpanded } = useGoalTags(initial);
  const [gradeMatch, setGradeMatch] = useState<"exact" | "at-least">(initial.gradeMatch ?? "exact");
  const [amount, setAmount] = useState(initial.amount);
  const schedule = useGoalSchedule(initial, goal, initialStartDate, today);
  const {
    period,
    setPeriod,
    startDate,
    endDate,
    setHasEndDate,
    setRecurringEndDate,
    setRecurring,
    repeat,
    selectedRecurringEndDate,
    invalidRecurringEnd,
    toggleRecurring,
    setCadence,
  } = schedule;
  const isEditing = mode === "edit";
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; field?: "endDate" } | null>(null);
  const endDateError = error?.field === "endDate" ? error.message : null;
  const backRef = useRef<HTMLButtonElement>(null);
  const categoryRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const isClimbing = category === "climbing";
  function validationError(): { message: string; field?: "endDate" } | null {
    if (goal !== "grade" && (!Number.isInteger(Number(amount)) || Number(amount) < 1))
      return { message: "Enter a whole number of at least 1." };
    if (repeat === "none" && period === "custom" && (!startDate || !endDate || endDate < startDate))
      return { message: END_DATE_ORDER_MESSAGE, field: "endDate" };
    if (selectedRecurringEndDate === "")
      return { message: END_DATE_MISSING_MESSAGE, field: "endDate" };
    if (invalidRecurringEnd) return { message: END_DATE_PAST_MESSAGE, field: "endDate" };
    return null;
  }
  function navigate(next: typeof step) {
    setStep(next);
    onStepChange?.(next);
    requestAnimationFrame(() => {
      (next === "details" ? backRef : categoryRef).current?.focus();
    });
  }

  return (
    <div
      className={`mx-auto flex w-full flex-col gap-3 text-foreground ${step === "details" ? "max-w-lg" : "max-w-xl"}`}
    >
      <section className="flex flex-col gap-3">
        {step === "category" ? (
          <>
            <div>
              <PageTitle className="text-foreground">What do you want to work on?</PageTitle>
            </div>
            <div className="flex flex-col gap-3">
              {categories.map(({ value, label, description, icon: Icon }, index) => (
                <ChoiceCard
                  key={value}
                  ref={index === 0 ? categoryRef : undefined}
                  size="lg"
                  onPress={() => {
                    if (value !== category) {
                      setRecurring(false);
                      setHasEndDate(false);
                      setRecurringEndDate("");
                      setCadence("month");
                      setPeriod("month");
                      setGoal(goalOptions[value][0].value);
                      setAmount(defaultAmount(value));
                    }
                    setCategory(value);
                    setError(null);
                    navigate("details");
                  }}
                >
                  <Icon aria-hidden className="size-5 shrink-0" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="font-medium">{label}</span>
                    <span className="text-sm font-normal text-muted">{description}</span>
                  </span>
                  <ArrowRight aria-hidden className="size-4 shrink-0" />
                </ChoiceCard>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3">
              <Button
                ref={backRef}
                isDisabled={pending}
                variant="ghost"
                onPress={() => (isEditing && onCancel ? onCancel() : navigate("category"))}
              >
                <ArrowLeft aria-hidden className="size-4" />
                Back
              </Button>
            </div>
            <PageTitle size="sm">
              {categories.find((item) => item.value === category)?.label}
            </PageTitle>
            <form
              className="flex flex-col gap-4"
              onSubmit={async (event) => {
                event.preventDefault();
                if (pending) return;
                const error = validationError();
                if (error) return setError(error);
                setError(null);
                setPending(true);
                onPendingChange?.(true);
                try {
                  if (onSave)
                    await onSave({
                      category,
                      goal,
                      discipline,
                      grade,
                      gradeMatch: goal === "volume" && grade !== "any" ? gradeMatch : "exact",
                      amount: goal === "grade" ? "1" : amount,
                      period: repeat === "none" ? period : repeat,
                      startDate,
                      endDate,
                      repeat,
                      recurringEndDate: selectedRecurringEndDate,
                      tags: submittedTags(goal, draft?.goal, tags),
                    });
                } catch (cause) {
                  const message =
                    cause instanceof Error ? cause.message : "Couldn't save the goal. Try again.";
                  setError(
                    END_DATE_MESSAGES.has(message) ? { message, field: "endDate" } : { message },
                  );
                } finally {
                  setPending(false);
                  onPendingChange?.(false);
                }
              }}
            >
              <fieldset disabled={pending} className="contents">
                {category !== "training" && (
                  <div className="flex flex-col gap-2">
                    <div
                      className="grid auto-cols-fr grid-flow-col gap-3"
                      role="group"
                      aria-label="Goal"
                    >
                      {goalOptions[category].map((option) => (
                        <ChoiceCard
                          key={option.value}
                          type="button"
                          aria-pressed={goal === option.value}
                          onPress={() => {
                            setGoal(option.value);
                            if (option.value === "grade" && grade === "any")
                              setGrade(nextGrade(nextGrades, discipline));
                          }}
                        >
                          {option.label}
                        </ChoiceCard>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-4">
                  {isClimbing && (
                    <fieldset>
                      <legend className="sr-only">Climbing discipline</legend>
                      <div className="flex flex-wrap gap-2">
                        {(Object.keys(DISCIPLINE_LABELS) as ClimbType[]).map((value) => (
                          <label
                            key={value}
                            className={`${choicePillClass(discipline === value, DISCIPLINE_CHIP_CLASSNAME[value])} inline-flex items-center has-focus-visible:status-focused`}
                          >
                            <input
                              type="radio"
                              name={`${id}-discipline`}
                              className="sr-only"
                              checked={discipline === value}
                              onChange={() => {
                                setDiscipline(value);
                                if (goal === "grade" || grade !== "any")
                                  setGrade(nextGrade(nextGrades, value));
                              }}
                            />
                            {DISCIPLINE_LABELS[value]}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {goal !== "grade" && (
                    <Checkbox
                      isSelected={repeat !== "none"}
                      onChange={(selected) => {
                        toggleRecurring(selected);
                        setError(null);
                      }}
                    >
                      <Checkbox.Content className="flex items-center gap-2">
                        <Checkbox.Control>
                          <Checkbox.Indicator />
                        </Checkbox.Control>
                        <span className="text-sm">Make this a recurring goal</span>
                      </Checkbox.Content>
                    </Checkbox>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-1 gap-y-4">
                  <GoalTargetFields
                    goal={goal}
                    isClimbing={isClimbing}
                    discipline={discipline}
                    amount={amount}
                    setAmount={setAmount}
                    grade={grade}
                    setGrade={setGrade}
                    gradeMatch={gradeMatch}
                    setGradeMatch={setGradeMatch}
                  />
                  <GoalTimeframeField
                    goal={goal}
                    schedule={schedule}
                    clearError={() => setError(null)}
                  />
                </div>
                <GoalDateFields
                  schedule={schedule}
                  endDateError={endDateError}
                  clearError={() => setError(null)}
                />
                {(goal === "training" || goal === "volume") && (
                  <GoalTagDisclosure
                    kind={goal}
                    tags={tags}
                    availableTags={availableTags}
                    expanded={tagsExpanded}
                    onToggle={() => {
                      setTagsExpanded(!tagsExpanded);
                      setError(null);
                    }}
                    onChange={setTags}
                  />
                )}
                {error && !endDateError && <InlineAlert>{error.message}</InlineAlert>}
                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-separator pt-4">
                  <Button type="submit" isPending={pending}>
                    {isEditing ? "Save changes" : "Create goal"}
                  </Button>
                </div>
              </fieldset>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
