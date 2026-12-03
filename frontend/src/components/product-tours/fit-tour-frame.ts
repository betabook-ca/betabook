import { onVisualViewportChange } from "@/lib/visual-viewport";

/** React ref callback that fits the demo below the header, even with the mobile keyboard open. */
export function fitTourFrame(frame: HTMLDivElement | null) {
  if (!frame) return;
  const measure = () => {
    const viewport = window.visualViewport;
    const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
    frame.style.height = `${Math.max(200, bottom - frame.getBoundingClientRect().top - 16)}px`;
  };
  const observer = new ResizeObserver(measure);
  observer.observe(frame);
  const unsubscribe = onVisualViewportChange(measure);
  measure();
  return () => {
    observer.disconnect();
    unsubscribe();
  };
}
