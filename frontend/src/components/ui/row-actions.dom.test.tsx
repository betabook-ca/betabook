import { act, fireEvent, render } from "@testing-library/react";
import { useEffect } from "react";
import { expect, it, vi } from "vitest";

import { useLongPressRow } from "./row-actions";

it("cancels a pending long press when its row unmounts", async () => {
  vi.useFakeTimers();
  const vibrate = vi.fn<() => boolean>().mockReturnValue(true);
  vi.stubGlobal("navigator", Object.create(navigator, { vibrate: { value: vibrate } }));
  function Row() {
    const { context, rowProps } = useLongPressRow();
    useEffect(() => context.register(() => {}), [context]);
    return <div {...rowProps}>Climb</div>;
  }
  try {
    const view = render(<Row />);
    const row = view.getByText("Climb");
    fireEvent.pointerDown(row, {
      pointerType: "touch",
      isPrimary: true,
      pointerId: 1,
      clientX: 1,
      clientY: 1,
    });
    expect(row).toHaveAttribute("data-pressing");
    view.unmount();
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(vibrate).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
