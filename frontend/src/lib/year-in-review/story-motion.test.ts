import { describe, expect, it } from "vitest";

import { MOTION_MS, pose, progressAt, riseAt, tickAt } from "./story-motion";

describe("story motion", () => {
  it("counts up from 0 after its wait and lands on the value", () => {
    expect(tickAt(54, 0, 200)).toBe(0);
    expect(tickAt(54, 200, 200)).toBe(0);
    const middle = tickAt(54, 200 + MOTION_MS.tick / 2, 200);
    expect(middle).toBeGreaterThan(27);
    expect(middle).toBeLessThan(54);
    expect(tickAt(54, 200 + MOTION_MS.tick, 200)).toBe(54);
    expect(tickAt(54, 10_000, 200)).toBe(54);
  });

  it("holds each part hidden until its delay, then settles at rest", () => {
    expect(progressAt(100, 300, 500)).toBe(0);
    expect(pose.up(0, 300)).toEqual({ alpha: 0, dy: 1.5, scale: 1, rotate: 0 });
    expect(pose.up(300 + MOTION_MS.up, 300)).toEqual({ alpha: 1, dy: 0, scale: 1, rotate: 0 });
    expect(pose.pop(0, 0).scale).toBeCloseTo(0.5);
    expect(pose.pop(MOTION_MS.pop, 0).scale).toBeCloseTo(1);
    expect(pose.stamp(MOTION_MS.stamp, 0).rotate).toBeCloseTo(-3);
  });

  it("raises a bar with a slight overshoot before it settles", () => {
    expect(riseAt(0, 500)).toBe(0);
    const peak = Math.max(...Array.from({ length: 70 }, (_, i) => riseAt(500 + i * 10, 500)));
    expect(peak).toBeGreaterThan(1);
    expect(riseAt(500 + MOTION_MS.rise, 500)).toBeCloseTo(1);
  });
});
