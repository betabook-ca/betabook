"use client";
import { useEffect, useRef, useState } from "react";

/** Keep chart coordinates in screen pixels so labels stay readable in narrow cards. */
export function useChartWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setWidth(Math.max(240, element.clientWidth));
    // oxlint-disable-next-line react-you-might-not-need-an-effect/no-external-store-subscription -- the measured element exists only after commit.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}
