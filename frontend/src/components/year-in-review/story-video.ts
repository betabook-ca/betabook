import { DISCIPLINE_LABELS } from "@/components/climbing/discipline-chip";
import {
  busiestMonthLine,
  disciplineBreakdown,
  hardestHeadline,
  monthName,
  storyDate,
  tripLines,
  voiceOf,
  type StorySlide,
  type Voice,
} from "@/lib/year-in-review";
import { artPose, PIECES, SCENES, type Placement } from "@/lib/year-in-review/story-art";
import { CARD_MS, pose, riseAt, tickAt, type Pose } from "@/lib/year-in-review/story-motion";

/** The downloadable story: every card drawn frame by frame on a canvas from
 * the same motion as the web player, then encoded to H.264 MP4 in the
 * browser. Nothing is uploaded. */

const VIDEO_WIDTH = 1080;
const VIDEO_HEIGHT = 1920;
const FPS = 30;
const PAD = 110;
const CONTENT = VIDEO_WIDTH - PAD * 2;
/** The closing card holds a little less than the others. */
const OUTRO_MS = 4000;
/** H.264 High at level 4.0 covers 1080×1920 at 30 fps. */
const CODEC = "avc1.640028";
/** The light versions of the brand, which read on every card's fill: the
 * icon and wordmark sit top left on every frame, the full lockup on the
 * closing one. */
const BRAND_SRC = {
  icon: "/branding/betabook-icon-dark.svg",
  wordmark: "/branding/betabook-wordmark-dark.svg",
  lockup: "/branding/betabook-lockup-dark.svg",
};
type Brand = Record<keyof typeof BRAND_SRC, HTMLImageElement | null>;

const BODY = '"DM Sans", Arial, sans-serif';
const DISPLAY = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A card's fill. The playful cards add a gradient end, a chalk-dot
 * pattern and drifting glyphs, as on the web player. */
type Palette = {
  fill: string;
  ink: string;
  to?: string;
  dots?: boolean;
  glyph?: string;
};
type Fill = "rust" | "blue" | "ochre" | "night" | "project" | "pump";
/** The logo's sun. */
const SUN = "#ef846c";
/** Where the glyphs drift: fractions of the frame, and their size in px. */
const GLYPH_SPOTS = [
  { x: 0.68, y: 0.12, size: 220, turn: 12 },
  { x: 0.08, y: 0.3, size: 110, turn: -18 },
  { x: 0.78, y: 0.62, size: 155, turn: 24 },
  { x: 0.2, y: 0.8, size: 265, turn: -8 },
  { x: 0.52, y: 0.48, size: 90, turn: 40 },
];
type Draw = { ctx: CanvasRenderingContext2D; t: number; ink: string; voice: Voice };

/** Whether this browser can make the MP4. Checked against the browser's own
 * encoder, so the muxer loads only when someone downloads. */
export async function canMakeStoryVideo(): Promise<boolean> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return false;
  try {
    const { supported } = await VideoEncoder.isConfigSupported({
      codec: CODEC,
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      framerate: FPS,
      bitrate: 8_000_000,
    });
    return supported === true;
  } catch {
    return false;
  }
}

function hex(value: string) {
  const digits = value.trim().replace("#", "");
  return [0, 2, 4].map((i) => Number.parseInt(digits.slice(i, i + 2), 16));
}
/** Mixes two hex colours, `share` of the first. */
function mix(a: string, b: string, share: number) {
  const [x, y] = [hex(a), hex(b)];
  return `rgb(${x.map((channel, i) => Math.round(channel * share + y[i] * (1 - share))).join(",")})`;
}

/** The player's slide fills, read from the page's palette. */
function palettes(): Record<Fill, Palette> {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  const primary = read("--palette-primary", "#994b35");
  const support = read("--palette-support", "#557bb5");
  const trad = read("--palette-trad", "#94713b");
  const night = read("--palette-night", "#191e25");
  const ink = read("--palette-ink", "#252423");
  const paper = read("--palette-paper", "#faf9f5");
  return {
    rust: { fill: primary, ink: paper },
    blue: { fill: mix(support, night, 0.78), ink: paper },
    ochre: { fill: mix(trad, ink, 0.82), ink: paper },
    night: { fill: night, ink: paper },
    project: { fill: night, to: mix(support, night, 0.85), ink: paper, dots: true, glyph: "↻" },
    pump: { fill: primary, to: SUN, ink: paper, glyph: "★" },
  };
}

const THEME: Record<StorySlide["kind"], Fill> = {
  title: "rust",
  days: "night",
  totals: "blue",
  rampage: "ochre",
  hardest: "rust",
  "new-grades": "night",
  "new-ground": "blue",
  home: "night",
  trip: "ochre",
  partner: "rust",
  project: "project",
  pump: "pump",
  outro: "rust",
};

function cardMs(slide: StorySlide) {
  return slide.kind === "outro" ? OUTRO_MS : CARD_MS;
}

/** Splits `text` into lines no wider than `width` in the current font. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, max = 3): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length <= max) return lines;
  const kept = lines.slice(0, max);
  kept[max - 1] = `${kept[max - 1].replace(/\s+\S*$/, "")}…`;
  return kept;
}

/** Shortens `text` with an ellipsis to fit `width` in the current font. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

type TextOptions = {
  size: number;
  italic?: boolean;
  font?: "body" | "display";
  weight?: number;
  align?: CanvasTextAlign;
  alpha?: number;
  tracking?: number;
  pose?: Pose;
};

/** Draws one line at baseline `y`, posed (faded, lifted, scaled or turned
 * about its middle) for the moment being drawn. */
function text(draw: Draw, value: string, x: number, y: number, options: TextOptions) {
  const { ctx, ink } = draw;
  const p = options.pose ?? { alpha: 1, dy: 0, scale: 1, rotate: 0 };
  if (p.alpha <= 0) return;
  ctx.save();
  ctx.font = `${options.italic ? "italic " : ""}${options.weight ?? 400} ${options.size}px ${options.font === "display" ? DISPLAY : BODY}`;
  ctx.letterSpacing = `${options.tracking ?? 0}px`;
  ctx.textAlign = options.align ?? "left";
  ctx.fillStyle = ink;
  ctx.globalAlpha = p.alpha * (options.alpha ?? 1);
  const width = ctx.measureText(value).width;
  const middle =
    options.align === "right" ? x - width / 2 : options.align === "center" ? x : x + width / 2;
  ctx.translate(middle, y - options.size * 0.35 + p.dy * options.size * 0.4);
  ctx.rotate((p.rotate * Math.PI) / 180);
  ctx.scale(p.scale, p.scale);
  ctx.fillText(value, x - middle, options.size * 0.35);
  ctx.restore();
}

function eyebrow(draw: Draw, value: string, y: number, delay = 0) {
  text(draw, value.toUpperCase(), PAD, y, {
    size: 40,
    weight: 600,
    tracking: 8,
    alpha: 0.8,
    pose: pose.up(draw.t, delay),
  });
}

function big(draw: Draw, value: number | string, y: number, delay = 0) {
  text(draw, typeof value === "number" ? value.toLocaleString() : value, PAD, y, {
    size: 300,
    font: "display",
    weight: 600,
    pose: pose.pop(draw.t, delay),
  });
}

function line(draw: Draw, value: string, y: number, delay: number, size = 60, alpha = 1) {
  text(draw, value, PAD, y, { size, alpha, pose: pose.up(draw.t, delay) });
}

/** A card's one-line aside, wrapped, from baseline `y`; returns the next baseline. */
function tagline(draw: Draw, value: string, y: number, wait: number, size = 54) {
  draw.ctx.font = `500 ${size}px ${BODY}`;
  let baseline = y;
  for (const part of wrap(draw.ctx, value, CONTENT, 3)) {
    text(draw, part, PAD, baseline, { size, weight: 500, pose: pose.up(draw.t, wait) });
    baseline += size * 1.25;
  }
  return baseline;
}

/** Lines of wrapped display type from baseline `y`; returns the next baseline. */
function heading(draw: Draw, value: string, y: number, size: number, motion: Pose) {
  draw.ctx.font = `600 ${size}px ${DISPLAY}`;
  let baseline = y;
  for (const part of wrap(draw.ctx, value, CONTENT, 2)) {
    text(draw, part, PAD, baseline, { size, font: "display", weight: 600, pose: motion });
    baseline += size * 1.1;
  }
  return baseline;
}

type Box = { x: number; y: number; width: number; height: number };
const CARD: Box = { x: 0, y: 0, width: VIDEO_WIDTH, height: VIDEO_HEIGHT };

/** The art behind a card, posed for this frame; see story-art. Placements
 * are fractions of `box`, the whole card unless given, and `fade` dims it. */
function shapes(draw: Draw, art: Placement[] = SCENES.gear, box = CARD, fade = 1) {
  const { ctx, t, ink } = draw;
  ctx.save();
  ctx.fillStyle = ink;
  for (const spot of art) {
    const piece = PIECES[spot.piece];
    const { rotate, lift, shift, alpha, scale: grow } = artPose(spot.motion, t, spot.phase);
    const scale = ((spot.size * box.width) / piece.width) * grow;
    const width = piece.width * scale;
    const height = piece.height * scale;
    // A quickdraw turns about its top; the rest turn about their centre.
    const swing = spot.motion === "swing";
    ctx.save();
    ctx.globalAlpha = Math.min(1, spot.opacity * alpha) * fade;
    ctx.translate(box.x + spot.x * box.width, box.y + spot.y * box.height);
    ctx.rotate((spot.turn * Math.PI) / 180);
    ctx.translate(shift * width, (swing ? -height / 2 : 0) - lift * height);
    ctx.rotate((rotate * Math.PI) / 180);
    ctx.scale(scale, scale);
    ctx.translate(-piece.width / 2, swing ? 0 : -piece.height / 2);
    for (const part of piece.parts) {
      // oxlint-disable-next-line unicorn/no-array-fill-with-reference-type -- canvas fill, not Array.fill.
      ctx.fill(new Path2D(part), "evenodd");
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawTitle(draw: Draw, year: number, whose: string) {
  shapes(draw);
  eyebrow(draw, "Year in review", 760);
  const { ctx } = draw;
  ctx.font = `600 340px ${DISPLAY}`;
  let x = PAD;
  const digits = String(year);
  for (let index = 0; index < digits.length; index += 1) {
    const digit = digits.charAt(index);
    text(draw, digit, x, 1090, {
      size: 340,
      font: "display",
      weight: 600,
      pose: pose.pop(draw.t, 200 + index * 140),
    });
    ctx.font = `600 340px ${DISPLAY}`;
    x += ctx.measureText(digit).width;
  }
  tagline(draw, `${whose} ${year} logbook, unpacked.`, 1210, 900, 66);
}

function drawDays(draw: Draw, slide: Extract<StorySlide, { kind: "days" }>) {
  shapes(draw);
  eyebrow(draw, "Days outside", 520);
  big(draw, tickAt(slide.daysOut, draw.t), 820);
  line(draw, slide.daysOut === 1 ? "day out" : "days out", 910, 200);
  const { ctx, ink } = draw;
  const gap = 18;
  const width = (CONTENT - gap * 11) / 12;
  const max = Math.max(1, ...slide.byMonth);
  for (const [index, days] of slide.byMonth.entries()) {
    const height = Math.max(12, (days / max) * 400) * riseAt(draw.t, 500 + index * 70);
    const x = PAD + index * (width + gap);
    ctx.save();
    ctx.fillStyle = ink;
    ctx.globalAlpha = index === slide.peakMonth ? 1 : 0.4;
    ctx.beginPath();
    ctx.roundRect(x, 1400 - height, width, height, [10, 10, 0, 0]);
    ctx.fill();
    ctx.restore();
    text(draw, MONTH_INITIALS[index], x + width / 2, 1460, {
      size: 36,
      align: "center",
      alpha: 0.7,
    });
  }
  if (slide.peakMonth !== null)
    tagline(
      draw,
      busiestMonthLine(slide.peakMonth + 1, monthName(slide.peakMonth + 1), draw.voice),
      1570,
      1500,
    );
}

function drawTotals(draw: Draw, slide: Extract<StorySlide, { kind: "totals" }>) {
  shapes(draw);
  eyebrow(draw, "The year at a glance", 560);
  big(draw, tickAt(slide.sends, draw.t), 860);
  line(draw, slide.sends === 1 ? "send" : "sends", 950, 200);
  line(draw, disciplineBreakdown(slide.byDiscipline), 1030, 400, 46, 0.8);
  big(draw, tickAt(slide.areas, draw.t, 500), 1360, 500);
  line(draw, slide.areas === 1 ? "area visited" : "areas visited", 1450, 700);
  tagline(draw, `${draw.voice.You} kept the logbook busy with fresh ticks.`, 1600, 1100);
}

function drawRampage(draw: Draw, slide: Extract<StorySlide, { kind: "rampage" }>) {
  shapes(draw, SCENES.rampage);
  const { ctx, t, ink } = draw;
  eyebrow(draw, "Boulder rampage", 520);
  big(draw, tickAt(slide.day.sends, t), 820);
  line(draw, slide.day.sends === 1 ? "send" : "sends", 910, 200);
  // vPoints: the day's summed V-grades, beside the send count.
  if (slide.day.vPoints !== null) {
    const right = PAD + CONTENT / 2;
    text(draw, tickAt(slide.day.vPoints, t, 400).toLocaleString(), right, 820, {
      size: 300,
      font: "display",
      weight: 600,
      pose: pose.pop(t, 400),
    });
    text(draw, "vPoints", right, 910, { size: 60, pose: pose.up(t, 600) });
  }
  const where = slide.day.place ? ` at ${slide.day.place.name}` : "";
  ctx.font = `400 46px ${BODY}`;
  const lines = wrap(ctx, `${storyDate(slide.day.date)}${where}`, CONTENT, 2);
  for (const [index, part] of lines.entries()) line(draw, part, 1000 + index * 58, 800, 46, 0.8);
  let x = PAD;
  let y = 1060 + lines.length * 58;
  for (const [index, climb] of slide.day.list.slice(0, 10).entries()) {
    ctx.font = `500 40px ${BODY}`;
    const label = fit(ctx, `${climb.climbName} ${climb.label}`, CONTENT - 48);
    const width = ctx.measureText(label).width + 48;
    if (x + width > VIDEO_WIDTH - PAD) {
      x = PAD;
      y += 92;
    }
    const p = pose.pop(t, 700 + index * 120);
    if (p.alpha > 0) {
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.translate(x + width / 2, y + 36);
      ctx.scale(p.scale, p.scale);
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      ctx.beginPath();
      ctx.roundRect(-width / 2, -36, width, 72, 36);
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.textAlign = "center";
      ctx.fillText(label, 0, 14);
      ctx.restore();
    }
    x += width + 16;
  }
  tagline(draw, `${draw.voice.You} unlocked that mental float clarity.`, y + 200, 1600);
}

/** One discipline gets the whole card; two or three stack, boulder first. */
function drawHardest(draw: Draw, slide: Extract<StorySlide, { kind: "hardest" }>) {
  const { ctx, t } = draw;
  shapes(draw, SCENES.grades);
  const [first] = slide.sends;
  if (slide.sends.length === 1 && first) {
    eyebrow(draw, `Hardest send · ${DISCIPLINE_LABELS[first.type]}`, 640);
    text(draw, first.label, PAD, 980, {
      size: 280,
      font: "display",
      weight: 600,
      pose: pose.stamp(t, 300),
    });
    const next = heading(draw, first.climbName, 1120, 76, pose.up(t, 900));
    line(draw, storyDate(first.dateSent), next + 10, 1100, 48, 0.8);
    tagline(draw, hardestHeadline(1, slide.year, draw.voice), next + 130, 1300);
    return;
  }
  eyebrow(draw, "Hardest sends", 400);
  const start = tagline(
    draw,
    hardestHeadline(slide.sends.length, slide.year, draw.voice),
    480,
    100,
  );
  for (const [index, top] of slide.sends.entries()) {
    const y = start + index * 360;
    const wait = index * 450;
    text(draw, DISCIPLINE_LABELS[top.type].toUpperCase(), PAD, y + 40, {
      size: 38,
      weight: 600,
      tracking: 8,
      alpha: 0.8,
      pose: pose.up(t, 200 + wait),
    });
    text(draw, top.label, PAD, y + 210, {
      size: 170,
      font: "display",
      weight: 600,
      pose: pose.stamp(t, 300 + wait),
    });
    ctx.font = `600 54px ${BODY}`;
    const name = fit(ctx, top.climbName, CONTENT);
    text(draw, name, PAD, y + 285, { size: 54, weight: 600, pose: pose.up(t, 600 + wait) });
    line(draw, storyDate(top.dateSent), y + 340, 700 + wait, 40, 0.8);
  }
}

function drawNewGround(draw: Draw, slide: Extract<StorySlide, { kind: "new-ground" }>) {
  const { ctx, ink } = draw;
  shapes(draw, SCENES.explore);
  eyebrow(draw, "Exploring new areas", 520);
  big(draw, tickAt(slide.areas, draw.t), 820);
  line(draw, slide.areas === 1 ? "new area" : "new areas", 910, 200);
  for (const [index, visit] of slide.firstVisits.entries()) {
    const y = 1070 + index * 130;
    const motion = pose.up(draw.t, 800 + index * 250);
    const days = plural(visit.days, "day");
    ctx.font = `400 52px ${BODY}`;
    const daysWidth = ctx.measureText(days).width;
    ctx.font = `600 56px ${BODY}`;
    const name = fit(ctx, visit.name, CONTENT - daysWidth - 40);
    text(draw, name, PAD, y, { size: 56, weight: 600, pose: motion });
    text(draw, days, VIDEO_WIDTH - PAD, y, { size: 52, align: "right", alpha: 0.8, pose: motion });
    ctx.save();
    ctx.globalAlpha = 0.3 * motion.alpha;
    ctx.fillStyle = ink;
    ctx.fillRect(PAD, y + 34, CONTENT, 3);
    ctx.restore();
  }
  tagline(
    draw,
    "Always down for a new approach trail (and getting slightly lost on it).",
    1120 + slide.firstVisits.length * 130,
    1700,
  );
}

function drawHome(draw: Draw, slide: Extract<StorySlide, { kind: "home" }>) {
  const { ctx, t, ink } = draw;
  shapes(draw, SCENES.home);
  eyebrow(draw, "Home crag", 400);
  let next = heading(draw, slide.name, 560, 110, pose.stamp(t, 200));
  if (slide.above) {
    ctx.font = `400 46px ${BODY}`;
    line(draw, fit(ctx, slide.above, CONTENT), next - 20, 400, 46, 0.8);
    next += 50;
  }
  big(draw, tickAt(slide.days, t, 600), next + 230, 600);
  line(
    draw,
    `of ${slide.totalDays} days out, with ${plural(slide.sends, "send")}`,
    next + 320,
    800,
    54,
  );
  let y = next + 470;
  for (const [index, wall] of slide.breakdown.entries()) {
    const motion = pose.up(t, 1000 + index * 250);
    const days = plural(wall.days, "day");
    ctx.font = `400 52px ${BODY}`;
    const daysWidth = ctx.measureText(days).width;
    ctx.font = `600 56px ${BODY}`;
    text(draw, fit(ctx, wall.name, CONTENT - daysWidth - 40), PAD, y, {
      size: 56,
      weight: 600,
      pose: motion,
    });
    text(draw, days, VIDEO_WIDTH - PAD, y, { size: 52, align: "right", alpha: 0.8, pose: motion });
    ctx.save();
    ctx.globalAlpha = 0.3 * motion.alpha;
    ctx.fillStyle = ink;
    ctx.fillRect(PAD, y + 34, CONTENT, 3);
    ctx.restore();
    y += 110;
  }
  tagline(draw, "Home is where the heart is.", y + 50, 1800);
}

function drawTrip(draw: Draw, slide: Extract<StorySlide, { kind: "trip" }>) {
  shapes(draw, SCENES.trip);
  eyebrow(draw, "Biggest trip", 560);
  heading(draw, slide.trip.name, 740, 120, pose.stamp(draw.t, 200));
  big(draw, tickAt(slide.trip.climbingDays, draw.t, 600), 1200, 600);
  line(draw, slide.trip.climbingDays === 1 ? "day climbing" : "days climbing", 1290, 800);
  const { ctx } = draw;
  ctx.font = `400 46px ${BODY}`;
  for (const [index, part] of tripLines(slide.trip).entries())
    line(draw, fit(ctx, part, CONTENT), 1400 + index * 62, 1200 + index * 200, 46, 0.8);
  tagline(draw, "Bags packed, forearms pumped, tick list stacked.", 1620, 1700);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")
  ).toUpperCase();
}

function drawPartner(draw: Draw, slide: Extract<StorySlide, { kind: "partner" }>) {
  const { ctx, t, ink } = draw;
  shapes(draw, SCENES["partner-heart"]);
  eyebrow(draw, "Favourite partner", 420);
  // Initials only: the file can travel anywhere, so no one's photo goes in it.
  const p = pose.pop(t, 200);
  if (p.alpha > 0) {
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.translate(PAD + 150, 650);
    ctx.scale(p.scale, p.scale);
    ctx.fillStyle = ink;
    ctx.globalAlpha = p.alpha * 0.2;
    ctx.beginPath();
    ctx.arc(0, 0, 150, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    text(draw, initials(slide.name), PAD + 150, 690, {
      size: 110,
      font: "display",
      weight: 600,
      align: "center",
      pose: p,
    });
  }
  const next = heading(draw, slide.name, 960, 110, pose.up(t, 500));
  line(
    draw,
    `${tickAt(slide.days, t, 700)} ${slide.days === 1 ? "day" : "days"} out together`,
    next + 20,
    700,
  );
  const end = tagline(
    draw,
    "Every good send starts with a solid catch (or a good spot).",
    next + 150,
    1200,
  );
  // The fists bump in a strip under the text, as on the web card.
  const strip = { x: PAD, y: end, width: CONTENT, height: CONTENT / 3 };
  shapes(draw, SCENES.partner, strip, pose.up(t, 1400).alpha);
}

function drawProject(draw: Draw, slide: Extract<StorySlide, { kind: "project" }>) {
  eyebrow(draw, "Still working on it", 560);
  const next = heading(draw, slide.climbName, 740, 120, pose.up(draw.t, 200));
  line(draw, slide.label, next, 400, 66, 0.8);
  big(draw, tickAt(slide.sessions, draw.t, 700), next + 380, 700);
  line(draw, "sessions and counting", next + 470, 900);
  tagline(draw, `Putting this one on notice for ${slide.nextYear}.`, next + 600, 1400);
}

function drawPump(draw: Draw, slide: Extract<StorySlide, { kind: "pump" }>) {
  eyebrow(draw, "Not worth the pump", 560);
  const next = heading(draw, slide.climbName, 740, 120, pose.up(draw.t, 200));
  line(draw, slide.label, next, 400, 66, 0.8);
  draw.ctx.font = `400 46px ${BODY}`;
  if (slide.where) line(draw, fit(draw.ctx, slide.where, CONTENT), next + 72, 500, 46, 0.8);
  const stars = next + (slide.where ? 72 : 0);
  // Only the stars it earned: dimmed empty ones read as full.
  for (let star = 1; star <= slide.rating; star += 1) {
    text(draw, "★", PAD + (star - 1) * 150, stars + 230, {
      size: 140,
      pose: pose.pop(draw.t, 700 + star * 150),
    });
  }
  // The climber's own words, quoted under the stars.
  if (slide.comment) quote(draw, slide.comment, stars + 330, 52, 10, 1600);
}

/** A climber's own words, italic beside a bar, from baseline `top`.
 * Returns the last line's baseline. */
function quote(draw: Draw, words: string, top: number, size: number, max: number, wait: number) {
  const { ctx, ink, t } = draw;
  const motion = pose.up(t, wait);
  ctx.font = `italic 400 ${size}px ${BODY}`;
  const lines = wrap(ctx, `“${words}”`, CONTENT - 40, max);
  const leading = size * 1.27;
  for (const [index, part] of lines.entries())
    text(draw, part, PAD + 40, top + index * leading, { size, italic: true, pose: motion });
  ctx.save();
  ctx.globalAlpha = 0.4 * motion.alpha;
  ctx.fillStyle = ink;
  ctx.fillRect(PAD, top - size * 0.92, 8, lines.length * leading + 10);
  ctx.restore();
  return top + (lines.length - 1) * leading;
}

/** The highest new grade of each discipline with its steps up; one
 * discipline gets a bigger grade. */
function drawNewGrades(draw: Draw, slide: Extract<StorySlide, { kind: "new-grades" }>) {
  const { ctx, t, ink } = draw;
  shapes(draw, SCENES.grades);
  const one = slide.disciplines.length === 1;
  eyebrow(draw, "New grade unlocked", one ? 600 : 480);
  let cursor = one ? 700 : 580;
  for (const [index, discipline] of slide.disciplines.entries()) {
    const top = discipline.steps.at(-1);
    if (!top) continue;
    const y = cursor;
    const wait = index * 600;
    const size = one ? 260 : 160;
    text(draw, DISCIPLINE_LABELS[discipline.type].toUpperCase(), PAD, y + 40, {
      size: 38,
      weight: 600,
      tracking: 8,
      alpha: 0.8,
      pose: pose.up(t, 200 + wait),
    });
    text(draw, top.label, PAD, y + 40 + size * 0.95, {
      size,
      font: "display",
      weight: 600,
      pose: pose.stamp(t, 300 + wait),
    });
    let baseline = y + 40 + size * 0.95 + (one ? 110 : 76);
    ctx.font = `600 54px ${BODY}`;
    text(draw, fit(ctx, `${top.climbName} · ${storyDate(top.date)}`, CONTENT), PAD, baseline, {
      size: 54,
      weight: 600,
      pose: pose.up(t, 600 + wait),
    });
    if (top.where) {
      baseline += one ? 62 : 52;
      ctx.font = `400 ${one ? 42 : 36}px ${BODY}`;
      line(draw, fit(ctx, top.where, CONTENT), baseline, 650 + wait, one ? 42 : 36, 0.8);
    }
    if (top.comment)
      baseline = quote(draw, top.comment, baseline + 70, one ? 48 : 40, one ? 10 : 4, 700 + wait);
    if (discipline.steps.length > 1) {
      baseline += 70;
      let x = PAD;
      for (const [position, step] of discipline.steps.entries()) {
        ctx.font = `600 40px ${BODY}`;
        const width = ctx.measureText(step.label).width + 44;
        const p = pose.pop(t, 800 + wait + position * 150);
        if (p.alpha > 0) {
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(x + width / 2, baseline - 14);
          ctx.scale(p.scale, p.scale);
          ctx.fillStyle = ink;
          ctx.globalAlpha = p.alpha * 0.15;
          ctx.beginPath();
          ctx.roundRect(-width / 2, -32, width, 64, 32);
          ctx.fill();
          ctx.globalAlpha = p.alpha;
          ctx.textAlign = "center";
          ctx.fillText(step.label, 0, 14);
          ctx.restore();
        }
        x += width + 14;
      }
    }
    if (discipline.firstYear) {
      baseline += 66;
      line(
        draw,
        `First year: ${discipline.firstYear.from} to ${discipline.firstYear.to}`,
        baseline,
        900 + wait,
        42,
        0.8,
      );
    }
    cursor = baseline + 100;
  }
}

/** The closing frame, the one card with the Betabook mark. */
/** The icon and wordmark, top left, as in the app's header. */
function drawMark(ctx: CanvasRenderingContext2D, brand: Brand) {
  const top = 100;
  const iconSize = 84;
  let x = PAD;
  if (brand.icon) {
    ctx.drawImage(brand.icon, x, top, iconSize, iconSize);
    x += iconSize + 16;
  }
  if (brand.wordmark) {
    const height = 60;
    const width =
      (height * brand.wordmark.naturalWidth) / Math.max(1, brand.wordmark.naturalHeight);
    ctx.drawImage(brand.wordmark, x, top + (iconSize - height) / 2, width, height);
  }
}

function drawOutro(draw: Draw, year: number, logo: HTMLImageElement | null) {
  const { ctx, t } = draw;
  shapes(draw);
  eyebrow(draw, "Year in review", 640);
  heading(draw, `That was ${year}.`, 860, 116, pose.pop(t, 200));
  const fade = pose.up(t, 900);
  if (logo && fade.alpha > 0) {
    const width = 720;
    const height = (width * logo.naturalHeight) / Math.max(1, logo.naturalWidth);
    ctx.save();
    ctx.globalAlpha = fade.alpha;
    ctx.drawImage(logo, (VIDEO_WIDTH - width) / 2, 1260 + fade.dy * 30, width, height);
    ctx.restore();
  }
  text(draw, "betabook.ca", VIDEO_WIDTH / 2, 1800, {
    size: 48,
    weight: 600,
    align: "center",
    pose: pose.up(t, 1100),
  });
}

/** Paints a card's background: a flat fill, or a gradient with chalk dots
 * and drifting glyphs on the playful cards. */
function fill(ctx: CanvasRenderingContext2D, palette: Palette, t: number) {
  ctx.save();
  if (palette.to) {
    // CSS's 160deg: from the top, leaning right as it falls.
    const gradient = ctx.createLinearGradient(0, 0, VIDEO_WIDTH * 0.36, VIDEO_HEIGHT);
    gradient.addColorStop(0.4, palette.fill);
    gradient.addColorStop(1, palette.to);
    ctx.fillStyle = gradient;
  } else ctx.fillStyle = palette.fill;
  ctx.fillRect(0, 0, VIDEO_WIDTH, VIDEO_HEIGHT);
  ctx.fillStyle = palette.ink;
  if (palette.dots) {
    ctx.globalAlpha = 0.13;
    for (let y = 39; y < VIDEO_HEIGHT; y += 78)
      for (let x = 39; x < VIDEO_WIDTH; x += 78) {
        ctx.beginPath();
        ctx.arc(x, y, 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
  }
  if (palette.glyph) {
    ctx.globalAlpha = 0.15;
    ctx.textBaseline = "top";
    for (const [index, spot] of GLYPH_SPOTS.entries()) {
      const drift = Math.sin(((t + index * 1300) / 6000) * Math.PI);
      ctx.save();
      ctx.translate(spot.x * VIDEO_WIDTH + drift * 40, spot.y * VIDEO_HEIGHT - drift * 28);
      ctx.rotate(((spot.turn + drift * 12) * Math.PI) / 180);
      ctx.font = `400 ${spot.size}px ${BODY}`;
      ctx.fillText(palette.glyph, 0, 0);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Draws `slide` as it looks `t` ms after it appears. */
function drawCard(
  ctx: CanvasRenderingContext2D,
  slide: StorySlide,
  t: number,
  whose: string,
  brand: Brand,
  colours = palettes(),
) {
  const palette = colours[THEME[slide.kind]];
  fill(ctx, palette, t);
  drawMark(ctx, brand);
  const draw: Draw = { ctx, t, ink: palette.ink, voice: voiceOf(whose) };
  switch (slide.kind) {
    case "title":
      return drawTitle(draw, slide.year, whose);
    case "days":
      return drawDays(draw, slide);
    case "totals":
      return drawTotals(draw, slide);
    case "rampage":
      return drawRampage(draw, slide);
    case "hardest":
      return drawHardest(draw, slide);
    case "new-grades":
      return drawNewGrades(draw, slide);
    case "new-ground":
      return drawNewGround(draw, slide);
    case "home":
      return drawHome(draw, slide);
    case "trip":
      return drawTrip(draw, slide);
    case "partner":
      return drawPartner(draw, slide);
    case "project":
      return drawProject(draw, slide);
    case "pump":
      return drawPump(draw, slide);
    case "outro":
      return drawOutro(draw, slide.year, brand.lockup);
    default:
      return undefined;
  }
}

async function loadImage(src: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

async function loadBrand(): Promise<Brand> {
  const [icon, wordmark, lockup] = await Promise.all([
    loadImage(BRAND_SRC.icon),
    loadImage(BRAND_SRC.wordmark),
    loadImage(BRAND_SRC.lockup),
  ]);
  return { icon, wordmark, lockup };
}

/** When a card's image is taken: every card has settled by then. */
const STILL_MS = 3500;

/** One card as a PNG, the frame the video shows once the card settles. */
export async function renderStoryCard({
  slide,
  whose,
}: {
  slide: StorySlide;
  whose: string;
}): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`400 40px ${BODY}`),
    document.fonts.load(`600 40px ${BODY}`),
  ]);
  const brand = await loadBrand();
  const canvas = document.createElement("canvas");
  canvas.width = VIDEO_WIDTH;
  canvas.height = VIDEO_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't draw the card.");
  drawCard(ctx, slide, STILL_MS, whose, brand);
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Couldn't draw the card."))),
      "image/png",
    ),
  );
}

/** "betabook-2026-04-rampage.png": in story order when saved together. */
export function storyCardFileName(year: number, position: number, kind: StorySlide["kind"]) {
  return `betabook-${year}-${String(position).padStart(2, "0")}-${kind}.png`;
}

/** Renders the story to an MP4, faster than real time: each frame is drawn
 * at its own moment rather than captured while playing. */
export async function renderStoryVideo({
  slides,
  whose,
  onProgress,
  signal,
}: {
  slides: StorySlide[];
  whose: string;
  onProgress: (share: number) => void;
  signal: AbortSignal;
}): Promise<Blob> {
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH } =
    await import("mediabunny");
  await Promise.all([
    document.fonts.load(`400 40px ${BODY}`),
    document.fonts.load(`600 40px ${BODY}`),
  ]);
  const brand = await loadBrand();
  const colours = palettes();
  const canvas = document.createElement("canvas");
  canvas.width = VIDEO_WIDTH;
  canvas.height = VIDEO_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't draw the video.");

  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target: new BufferTarget(),
  });
  const source = new CanvasSource(canvas, { codec: "avc", quality: QUALITY_HIGH });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();

  const total = slides.reduce((sum, slide) => sum + Math.round((cardMs(slide) / 1000) * FPS), 0);
  let frame = 0;
  // Frames go in one at a time, in order: each is drawn on the one canvas
  // and must reach the encoder before the next overwrites it.
  for (const slide of slides) {
    const frames = Math.round((cardMs(slide) / 1000) * FPS);
    for (let index = 0; index < frames; index += 1) {
      if (signal.aborted) {
        // oxlint-disable-next-line no-await-in-loop -- cancelling ends the loop.
        await output.cancel();
        throw new DOMException("Cancelled", "AbortError");
      }
      drawCard(ctx, slide, (index * 1000) / FPS, whose, brand, colours);
      // oxlint-disable-next-line no-await-in-loop -- frames encode in order from one canvas.
      await source.add(frame / FPS, 1 / FPS);
      frame += 1;
      if (frame % 10 === 0) {
        onProgress(frame / total);
        // Lets the page paint the progress between batches.
        // oxlint-disable-next-line no-await-in-loop -- yields to paint between batches.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
  }
  await output.finalize();
  const buffer = output.target.buffer;
  if (!buffer) throw new Error("Couldn't finish the video.");
  onProgress(1);
  return new Blob([buffer], { type: "video/mp4" });
}

/** Hands the file to the share sheet on phones (Photos, Instagram,
 * Messages), and downloads it everywhere else. */
export async function saveStoryVideo(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: "video/mp4" });
  const phone = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
