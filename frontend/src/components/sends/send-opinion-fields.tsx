import { RatingField } from "@/components/climbing/rating-field";
import type { ClimbType } from "@/lib/grades";
import type { GradeFeel } from "@/lib/sends";

import { GradeFeelField, SuggestedGradeField } from "./send-fields";

export function SendOpinionFields({
  climbType,
  rating,
  suggestedGrade,
  gradeFeel,
  onRating,
  onSuggestedGrade,
  onGradeFeel,
}: {
  climbType: ClimbType;
  rating: number | null;
  suggestedGrade: string;
  gradeFeel: GradeFeel;
  onRating: (value: number | null) => void;
  onSuggestedGrade: (value: string) => void;
  onGradeFeel: (value: GradeFeel) => void;
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <RatingField value={rating} onValueChange={onRating} />
        <SuggestedGradeField
          climbType={climbType}
          value={suggestedGrade}
          onChange={onSuggestedGrade}
        />
      </div>
      <GradeFeelField value={gradeFeel} onChange={onGradeFeel} />
    </>
  );
}
