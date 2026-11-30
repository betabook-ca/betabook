/**
 * The story cards' motion as plain functions of time, for drawing a card at
 * any moment. The downloadable video draws every frame from these; the web
 * player animates the same parts in CSS (`story-player.module.css`), so the
 * durations here match it.
 */

/** Milliseconds each card plays, in the player and in the video. */
export const CARD_MS = 5000;
export const MOTION_MS = { up: 550, pop: 500, stamp: 600, rise: 700, grow: 650, tick: 1100 };

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** How far an animation that starts at `delay` and lasts `duration` has run at `t`, 0–1. */
export function progressAt(t: number, delay: number, duration: number): number {
  return clamp((t - delay) / duration);
}

function easeOut(p: number): number {
  return 1 - (1 - p) ** 3;
}

/** Overshoots a little before settling, like a pop. */
function backOut(p: number, overshoot = 1.7): number {
  const q = p - 1;
  return 1 + (overshoot + 1) * q ** 3 + overshoot * q ** 2;
}

/** A counter's value at `t`, counting up from 0 after `wait` ms. */
export function tickAt(value: number, t: number, wait = 0): number {
  return Math.round(value * easeOut(progressAt(t, wait, MOTION_MS.tick)));
}

export type Pose = { alpha: number; dy: number; scale: number; rotate: number };

/** Each part's pose at `t`: opacity, vertical offset (in units of the part's
 * height scale), scale and rotation in degrees. */
export const pose = {
  up(t: number, delay: number): Pose {
    const p = easeOut(progressAt(t, delay, MOTION_MS.up));
    return { alpha: p, dy: (1 - p) * 1.5, scale: 1, rotate: 0 };
  },
  pop(t: number, delay: number): Pose {
    const raw = progressAt(t, delay, MOTION_MS.pop);
    return { alpha: easeOut(raw), dy: 0, scale: 0.5 + 0.5 * backOut(raw), rotate: 0 };
  },
  stamp(t: number, delay: number): Pose {
    const raw = progressAt(t, delay, MOTION_MS.stamp);
    const p = backOut(raw, 1.2);
    return { alpha: easeOut(raw), dy: 0, scale: 1.6 - 0.6 * p, rotate: -8 + 5 * p };
  },
};

/** A bar's growth at `t`, 0–1 with a slight overshoot. */
export function riseAt(t: number, delay: number, duration = MOTION_MS.rise): number {
  return Math.max(0, backOut(progressAt(t, delay, duration), 1.2));
}
