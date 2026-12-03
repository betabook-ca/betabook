"use client";

import { useEffect, useRef, useState } from "react";

const DURATION_MS = 900;

/**
 * A number that counts up when it scrolls into view. The server renders the
 * final value, so the page reads correctly without JavaScript and nothing
 * flashes for a number already on screen at load. Reduced motion keeps it
 * static.
 */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  // A new value shows at once; the effect below may then count up to it. The
  // effect's early returns would otherwise leave the old number on screen.
  const [target, setTarget] = useState(value);
  if (target !== value) {
    setTarget(value);
    setShown(value);
  }

  useEffect(() => {
    const node = ref.current;
    if (!node || value <= 1) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) return;
    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight && rect.bottom > 0) return;
    let frame = 0;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      // The setting can change after the page loads.
      if (reduced.matches) return;
      const start = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / DURATION_MS);
        setShown(Math.round(value * (1 - (1 - progress) ** 3)));
        if (progress < 1) frame = requestAnimationFrame(tick);
      };
      setShown(0);
      frame = requestAnimationFrame(tick);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);

  return (
    <span ref={ref} className={className}>
      {shown.toLocaleString()}
    </span>
  );
}
