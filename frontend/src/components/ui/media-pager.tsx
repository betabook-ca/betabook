import { Button } from "@heroui/react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function MediaPager({
  index,
  count,
  onPage,
}: {
  index: number;
  count: number;
  onPage: (index: number) => void;
}) {
  if (count <= 1) return null;
  return (
    <div className="flex w-full items-center justify-between gap-3 border-t border-separator pt-3">
      <Button size="sm" variant="ghost" isDisabled={index === 0} onPress={() => onPage(index - 1)}>
        <ChevronLeft aria-hidden className="size-4" />
        Previous
      </Button>
      <span role="status" className="text-sm text-muted tabular-nums">
        {index + 1} of {count}
      </span>
      <Button
        size="sm"
        variant="ghost"
        isDisabled={index === count - 1}
        onPress={() => onPage(index + 1)}
      >
        Next
        <ChevronRight aria-hidden className="size-4" />
      </Button>
    </div>
  );
}
