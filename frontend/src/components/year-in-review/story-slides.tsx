import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { DISCIPLINE_LABELS } from "@/components/climbing/discipline-chip";
import { UserAvatar } from "@/components/ui/user-avatar";
import { SITE_LOCKUP_ALT } from "@/lib/site";
import {
  busiestMonthLine,
  disciplineBreakdown,
  hardestHeadline,
  monthName,
  storyDate,
  tripLines,
  voiceOf,
  type DayHighlight,
  type StorySlide,
  type Voice,
} from "@/lib/year-in-review";
import { PIECES, SCENES, type ArtMotion, type Placement } from "@/lib/year-in-review/story-art";

import styles from "./story-player.module.css";

const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const TICK_MS = 1100;
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Stagger for one animated part, in milliseconds. */
const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/** A number that counts up from 0 when its slide appears, after `wait` ms.
 * Reduced motion shows the final value at once. */
function Ticker({
  value,
  wait = 0,
  className,
}: {
  value: number;
  wait?: number;
  className?: string;
}) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? value : 0));
  useEffect(() => {
    if (prefersReducedMotion() || value <= 0) return;
    let frame = 0;
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const progress = Math.min(1, Math.max(0, now - start - wait) / TICK_MS);
      setShown(Math.round(value * (1 - (1 - progress) ** 3)));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, wait]);
  return <span className={clsx("tabular-nums", className)}>{shown.toLocaleString()}</span>;
}

function Eyebrow({ children, wait = 0 }: { children: ReactNode; wait?: number }) {
  return (
    <p
      className={clsx(styles.up, "text-sm font-semibold tracking-widest uppercase opacity-80")}
      style={delay(wait)}
    >
      {children}
    </p>
  );
}

function Big({ children, wait = 0 }: { children: ReactNode; wait?: number }) {
  return (
    <p
      className={clsx(styles.pop, "font-display text-8xl leading-none font-semibold")}
      style={delay(wait)}
    >
      {children}
    </p>
  );
}

function Line({
  children,
  wait = 0,
  className,
}: {
  children: ReactNode;
  wait?: number;
  className?: string;
}) {
  return (
    <p className={clsx(styles.up, "text-xl", className)} style={delay(wait)}>
      {children}
    </p>
  );
}

/** A card's one-line aside, in the story's own voice. */
function Tagline({ children, wait }: { children: ReactNode; wait: number }) {
  return (
    <p className={clsx(styles.up, "text-xl font-medium text-pretty")} style={delay(wait)}>
      {children}
    </p>
  );
}

const ART_MOTION: Record<ArtMotion, string | undefined> = {
  still: undefined,
  float: styles.float,
  swing: styles.swing,
  "bump-right": styles.bumpRight,
  "bump-left": styles.bumpLeft,
  flash: styles.flash,
  burst: styles.burst,
  punch: styles.punch,
};

/** The art moving behind a card, filling its nearest positioned box: climbing
 * gear on most cards, travel pieces on the exploring and trip cards. */
export function StoryArt({ art }: { art: Placement[] }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {art.map((spot) => {
        const piece = PIECES[spot.piece];
        return (
          <span
            key={spot.piece}
            className="absolute block"
            style={{
              left: `${spot.x * 100}%`,
              top: `${spot.y * 100}%`,
              width: `${spot.size * 100}%`,
              transform: `translate(-50%, -50%) rotate(${spot.turn}deg)`,
            }}
          >
            <svg
              viewBox={`0 0 ${piece.width} ${piece.height}`}
              className={clsx(styles.art, ART_MOTION[spot.motion], "block h-auto w-full")}
              style={{ ...delay(-spot.phase), "--o": spot.opacity } as CSSProperties}
            >
              {piece.parts.map((part) => (
                <path key={part} d={part} fill="currentColor" fillRule="evenodd" />
              ))}
            </svg>
          </span>
        );
      })}
    </div>
  );
}

/** Glyphs drifting across a playful card: loops for a project gone back to
 * again and again, stars for the pump card. */
const GLYPH_SPOTS = [
  { top: "12%", left: "68%", size: "5rem", turn: 12 },
  { top: "30%", left: "8%", size: "2.5rem", turn: -18 },
  { top: "62%", left: "78%", size: "3.5rem", turn: 24 },
  { top: "80%", left: "20%", size: "6rem", turn: -8 },
  { top: "48%", left: "52%", size: "2rem", turn: 40 },
];
function Glyphs({ glyph }: { glyph: string }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {GLYPH_SPOTS.map((spot, index) => (
        <span
          key={`${spot.top}-${spot.left}`}
          className={clsx(styles.drift, "absolute leading-none opacity-15")}
          style={{
            top: spot.top,
            left: spot.left,
            fontSize: spot.size,
            rotate: `${spot.turn}deg`,
            ...delay(-index * 1300),
          }}
        >
          {glyph}
        </span>
      ))}
    </div>
  );
}

/** The slide's fill: each kind has its own colour, so the story changes
 * colour as it plays. */
const THEME: Record<StorySlide["kind"], string> = {
  title: styles.rust,
  days: styles.night,
  totals: styles.blue,
  rampage: styles.ochre,
  hardest: styles.rust,
  "new-grades": styles.night,
  "new-ground": styles.blue,
  home: styles.night,
  trip: styles.ochre,
  partner: styles.rust,
  project: styles.project,
  pump: styles.pump,
  outro: styles.rust,
};

export function slideTheme(slide: StorySlide) {
  return THEME[slide.kind];
}

function MonthBars({ byMonth, peak }: { byMonth: number[]; peak: number | null }) {
  const max = Math.max(1, ...byMonth);
  const months = byMonth.map((days, index) => ({
    days,
    index,
    name: monthName(index + 1),
    initial: MONTH_INITIALS[index],
  }));
  return (
    <div className="flex h-40 items-end gap-1.5" aria-hidden="true">
      {months.map(({ days, index, name, initial }) => (
        <div key={name} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
          <div
            className={clsx(
              styles.rise,
              "w-full rounded-t-sm bg-current",
              index === peak ? "opacity-100" : "opacity-40",
            )}
            style={{ height: `${Math.max(4, (days / max) * 100)}%`, ...delay(500 + index * 70) }}
          />
          <span className="text-xs opacity-70">{initial}</span>
        </div>
      ))}
    </div>
  );
}

function TitleSlide({ year, whose }: { year: number; whose: string }) {
  const digits = String(year).padStart(4, "0");
  const digit = (position: number) => (
    <span className={clsx(styles.pop, "inline-block")} style={delay(200 + position * 140)}>
      {digits[position]}
    </span>
  );
  return (
    <>
      <StoryArt art={SCENES.gear} />
      <Eyebrow>Year in review</Eyebrow>
      <p
        className="font-display text-[7.5rem] leading-none font-semibold"
        aria-label={String(year)}
      >
        {digit(0)}
        {digit(1)}
        {digit(2)}
        {digit(3)}
      </p>
      <Line wait={900} className="text-2xl">
        {whose} {year} logbook, unpacked.
      </Line>
    </>
  );
}

function OutroSlide({
  year,
  onReplay,
  onClose,
  extra,
}: {
  year: number;
  onReplay: () => void;
  onClose: () => void;
  extra?: ReactNode;
}) {
  return (
    <>
      <StoryArt art={SCENES.gear} />
      <Eyebrow>Year in review</Eyebrow>
      <p
        className={clsx(styles.pop, "font-display text-6xl leading-tight font-semibold")}
        style={delay(200)}
      >
        That was {year}.
      </p>
      {/* The light lockup always: the closing card is rust in both themes. */}
      <img
        src="/branding/betabook-lockup-dark.svg"
        alt={SITE_LOCKUP_ALT}
        width={500}
        height={320}
        className={clsx(styles.up, "mx-auto h-auto w-full max-w-80")}
        style={delay(500)}
      />
      <div className={clsx(styles.up, "relative z-10 flex flex-col gap-3")} style={delay(700)}>
        <Button
          size="lg"
          variant="ghost"
          onPress={onReplay}
          className="rounded-full bg-current/15 text-current"
        >
          Watch again
        </Button>
        <Button
          size="lg"
          onPress={onClose}
          className="rounded-full bg-[var(--palette-paper)] text-[var(--palette-ink)]"
        >
          See the full recap
        </Button>
        {extra}
      </div>
    </>
  );
}

function DaysSlide({
  daysOut,
  byMonth,
  peak,
  voice,
}: {
  daysOut: number;
  byMonth: number[];
  peak: number | null;
  voice: Voice;
}) {
  return (
    <>
      <StoryArt art={SCENES.gear} />
      <Eyebrow>Days outside</Eyebrow>
      <Big>
        <Ticker value={daysOut} />
      </Big>
      <Line wait={200}>{daysOut === 1 ? "day out" : "days out"}</Line>
      <MonthBars byMonth={byMonth} peak={peak} />
      {peak !== null && (
        <Tagline wait={1500}>{busiestMonthLine(peak + 1, monthName(peak + 1), voice)}</Tagline>
      )}
    </>
  );
}

function PumpSlide({
  climbName,
  label,
  where,
  rating,
  comment,
}: {
  climbName: string;
  label: string;
  where: string | null;
  rating: number;
  comment: string | null;
}) {
  return (
    <>
      <Glyphs glyph="★" />
      <Eyebrow>Not worth the pump</Eyebrow>
      <p
        className={clsx(styles.up, "font-display text-5xl leading-tight font-semibold")}
        style={delay(200)}
      >
        {climbName}
      </p>
      <Line wait={400} className="text-2xl opacity-80">
        {label}
      </Line>
      {where && (
        <p className={clsx(styles.up, "-mt-3 text-base opacity-80")} style={delay(500)}>
          {where}
        </p>
      )}
      <p className="text-5xl" aria-label={`${rating} of 5 stars`}>
        {/* Only the stars it earned: dimmed empty ones read as full on a phone. */}
        {Array.from({ length: rating }, (_, index) => index + 1).map((star) => (
          <span
            key={star}
            className={clsx(styles.pop, "inline-block")}
            style={delay(700 + star * 150)}
          >
            ★
          </span>
        ))}
      </p>
      {comment && (
        <blockquote
          className={clsx(
            styles.up,
            "line-clamp-10 border-l-4 border-current/40 pl-4 text-lg italic",
          )}
          style={delay(1600)}
        >
          “{comment}”
        </blockquote>
      )}
    </>
  );
}

/** The hardest send of each discipline climbed, one under another. A
 * single discipline gets the whole card. */
function HardestSlide({
  sends,
  year,
  voice,
}: {
  sends: Extract<StorySlide, { kind: "hardest" }>["sends"];
  year: number;
  voice: Voice;
}) {
  const one = sends.length === 1;
  return (
    <>
      <StoryArt art={SCENES.grades} />
      <Eyebrow>
        {one ? `Hardest send · ${DISCIPLINE_LABELS[sends[0].type]}` : "Hardest sends"}
      </Eyebrow>
      <Tagline wait={100}>{hardestHeadline(sends.length, year, voice)}</Tagline>
      <ul className="flex flex-col gap-5">
        {sends.map((top, index) => (
          <li key={top.type} className="flex flex-col gap-1">
            {!one && (
              <span
                className={clsx(
                  styles.up,
                  "text-sm font-semibold tracking-widest uppercase opacity-80",
                )}
                style={delay(200 + index * 450)}
              >
                {DISCIPLINE_LABELS[top.type]}
              </span>
            )}
            <span
              className={clsx(
                styles.stamp,
                "w-fit font-display leading-none font-semibold",
                one ? "text-[6.5rem]" : "text-6xl",
              )}
              style={delay(300 + index * 450)}
            >
              {top.label}
            </span>
            <span
              className={clsx(styles.up, one ? "text-2xl font-semibold" : "text-lg font-semibold")}
              style={delay(600 + index * 450)}
            >
              {top.climbName}
              <span className="font-normal opacity-80"> · {storyDate(top.dateSent)}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** The biggest bouldering day: sends and vPoints side by side, then the
 * problems sent. */
function RampageSlide({ day, voice }: { day: DayHighlight; voice: Voice }) {
  return (
    <>
      <StoryArt art={SCENES.rampage} />
      <Eyebrow>Boulder rampage</Eyebrow>
      <div className="flex flex-wrap gap-x-10 gap-y-4">
        <div>
          <Big>
            <Ticker value={day.sends} />
          </Big>
          <Line wait={200}>{day.sends === 1 ? "send" : "sends"}</Line>
        </div>
        {day.vPoints !== null && (
          <div>
            <Big wait={400}>
              <Ticker value={day.vPoints} wait={400} />
            </Big>
            <Line wait={600}>vPoints</Line>
          </div>
        )}
      </div>
      <Line wait={800} className="text-base opacity-80">
        {storyDate(day.date)}
        {day.place ? ` at ${day.place.name}` : ""}
      </Line>
      <ul className="flex flex-wrap gap-1.5 text-sm">
        {day.list.slice(0, 10).map((climb, index) => (
          <li
            key={climb.climbId}
            className={clsx(styles.pop, "rounded-full bg-black/20 px-2.5 py-1 font-medium")}
            style={delay(700 + index * 120)}
          >
            {climb.climbName} {climb.label}
          </li>
        ))}
      </ul>
      <Tagline wait={1600}>{voice.You} unlocked that mental float clarity.</Tagline>
    </>
  );
}

/** The highest new grade of each discipline, stamped in, with the steps
 * that led to it. One discipline gets the whole card. */
function HomeSlide({ slide }: { slide: Extract<StorySlide, { kind: "home" }> }) {
  return (
    <>
      <StoryArt art={SCENES.home} />
      <Eyebrow>{slide.spread ? "All over the map" : "Home crag"}</Eyebrow>
      <div className="flex flex-col gap-1">
        <p
          className={clsx(styles.stamp, "font-display text-5xl leading-tight font-semibold")}
          style={delay(200)}
        >
          {slide.name}
        </p>
        {slide.above && (
          <p className={clsx(styles.up, "text-base opacity-80")} style={delay(400)}>
            {slide.above}
          </p>
        )}
      </div>
      <div>
        <Big wait={600}>
          <Ticker value={slide.days} wait={600} />
        </Big>
        <Line wait={800}>
          {slide.spread
            ? `days out around ${slide.name}`
            : `of ${slide.totalDays} days out, with ${plural(slide.sends, "send")}`}
        </Line>
      </div>
      {slide.breakdown.length > 0 && (
        <ul className="flex flex-col gap-2">
          {slide.breakdown.map((wall, index) => (
            <li
              key={wall.name}
              className={clsx(
                styles.up,
                "flex justify-between gap-3 border-b border-current/30 pb-2 text-lg",
              )}
              style={delay(1000 + index * 250)}
            >
              <span className="truncate font-semibold">{wall.name}</span>
              <span className="shrink-0 opacity-80">{plural(wall.days, "day")}</span>
            </li>
          ))}
        </ul>
      )}
      <Tagline wait={1800}>
        {slide.spread
          ? "No home crag, just a lot of good ones."
          : "Where the approach is muscle memory."}
      </Tagline>
    </>
  );
}

function NewGradesSlide({
  disciplines,
}: {
  disciplines: Extract<StorySlide, { kind: "new-grades" }>["disciplines"];
}) {
  const one = disciplines.length === 1;
  return (
    <>
      <StoryArt art={SCENES.grades} />
      <Eyebrow>New grade unlocked</Eyebrow>
      <ul className="flex flex-col gap-6">
        {disciplines.map((discipline, index) => {
          const wait = index * 600;
          const top = discipline.steps.at(-1);
          if (!top) return null;
          return (
            <li key={discipline.type} className="flex flex-col gap-1.5">
              <span
                className={clsx(
                  styles.up,
                  "text-sm font-semibold tracking-widest uppercase opacity-80",
                )}
                style={delay(200 + wait)}
              >
                {DISCIPLINE_LABELS[discipline.type]}
              </span>
              <span
                className={clsx(
                  styles.stamp,
                  "w-fit font-display leading-none font-semibold",
                  one ? "text-[6.5rem]" : "text-6xl",
                )}
                style={delay(300 + wait)}
              >
                {top.label}
              </span>
              <span className={clsx(styles.up, "text-lg font-semibold")} style={delay(600 + wait)}>
                {top.climbName}
                <span className="font-normal opacity-80"> · {storyDate(top.date)}</span>
              </span>
              {top.where && (
                <span className={clsx(styles.up, "text-sm opacity-80")} style={delay(650 + wait)}>
                  {top.where}
                </span>
              )}
              {top.comment && (
                <blockquote
                  className={clsx(
                    styles.up,
                    "border-l-4 border-current/40 pl-3 italic",
                    one ? "line-clamp-10 text-lg" : "line-clamp-4 text-base",
                  )}
                  style={delay(700 + wait)}
                >
                  “{top.comment}”
                </blockquote>
              )}
              {discipline.steps.length > 1 && (
                <span className="flex flex-wrap items-center gap-1.5 text-sm" aria-label="Steps up">
                  {discipline.steps.map((step, position) => (
                    <span
                      key={`${step.label}-${step.date}`}
                      className={clsx(
                        styles.pop,
                        "rounded-full bg-current/15 px-2.5 py-0.5 font-semibold",
                      )}
                      style={delay(800 + wait + position * 150)}
                    >
                      {step.label}
                    </span>
                  ))}
                </span>
              )}
              {discipline.firstYear && (
                <span className={clsx(styles.up, "text-sm opacity-80")} style={delay(900 + wait)}>
                  First year: {discipline.firstYear.from} to {discipline.firstYear.to}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** One card's content. `whose` is "Your" on the owner's page and the
 * owner's name on a link. */
export function SlideContent({
  slide,
  whose,
  onReplay,
  onClose,
  extra,
}: {
  slide: StorySlide;
  whose: string;
  onReplay: () => void;
  onClose: () => void;
  /** Shown under the closing card's buttons: the owner's download. */
  extra?: ReactNode;
}) {
  switch (slide.kind) {
    case "title":
      return <TitleSlide year={slide.year} whose={whose} />;
    case "days":
      return (
        <DaysSlide
          daysOut={slide.daysOut}
          byMonth={slide.byMonth}
          peak={slide.peakMonth}
          voice={voiceOf(whose)}
        />
      );
    case "totals":
      return (
        <>
          <StoryArt art={SCENES.gear} />
          <Eyebrow>The year at a glance</Eyebrow>
          <div className="flex flex-col gap-6">
            <div>
              <Big>
                <Ticker value={slide.sends} />
              </Big>
              <Line wait={200}>{slide.sends === 1 ? "send" : "sends"}</Line>
              <Line wait={400} className="text-base opacity-80">
                {disciplineBreakdown(slide.byDiscipline)}
              </Line>
            </div>
            <div>
              <Big wait={500}>
                <Ticker value={slide.areas} wait={500} />
              </Big>
              <Line wait={700}>{slide.areas === 1 ? "area visited" : "areas visited"}</Line>
            </div>
          </div>
          <Tagline wait={1100}>
            {voiceOf(whose).You} kept the logbook busy with fresh ticks.
          </Tagline>
        </>
      );
    case "rampage":
      return <RampageSlide day={slide.day} voice={voiceOf(whose)} />;
    case "hardest":
      return <HardestSlide sends={slide.sends} year={slide.year} voice={voiceOf(whose)} />;
    case "new-grades":
      return <NewGradesSlide disciplines={slide.disciplines} />;
    case "new-ground":
      return (
        <>
          <StoryArt art={SCENES.explore} />
          <Eyebrow>Exploring new areas</Eyebrow>
          <Big>
            <Ticker value={slide.areas} />
          </Big>
          <Line wait={200}>{slide.areas === 1 ? "new area" : "new areas"}</Line>
          <ul className="flex flex-col gap-2">
            {slide.firstVisits.map((visit, index) => (
              <li
                key={visit.name}
                className={clsx(
                  styles.up,
                  "flex justify-between gap-3 border-b border-current/30 pb-2 text-lg",
                )}
                style={delay(800 + index * 250)}
              >
                <span className="truncate font-semibold">{visit.name}</span>
                <span className="shrink-0 opacity-80">{plural(visit.days, "day")}</span>
              </li>
            ))}
          </ul>
          <Tagline wait={1700}>
            Always down for a new approach trail (and getting slightly lost on it).
          </Tagline>
        </>
      );
    case "home":
      return <HomeSlide slide={slide} />;
    case "trip":
      return (
        <>
          <StoryArt art={SCENES.trip} />
          <Eyebrow>Biggest trip</Eyebrow>
          <p
            className={clsx(styles.stamp, "font-display text-5xl leading-tight font-semibold")}
            style={delay(200)}
          >
            {slide.trip.name}
          </p>
          <div>
            <Big wait={600}>
              <Ticker value={slide.trip.climbingDays} wait={600} />
            </Big>
            <Line wait={800}>
              {slide.trip.climbingDays === 1 ? "day climbing" : "days climbing"}
            </Line>
          </div>
          {tripLines(slide.trip).map((text, index) => (
            <Line key={text} wait={1200 + index * 200} className="text-base opacity-80">
              {text}
            </Line>
          ))}
          <Tagline wait={1700}>Bags packed, forearms pumped, tick list stacked.</Tagline>
        </>
      );
    case "partner":
      return (
        <>
          <Eyebrow>Favourite partner</Eyebrow>
          <span className={clsx(styles.pop, "block w-fit")} style={delay(200)}>
            <UserAvatar
              name={slide.name}
              image={slide.image}
              size="lg"
              className="size-28 text-4xl"
            />
          </span>
          <p className={clsx(styles.up, "font-display text-5xl font-semibold")} style={delay(500)}>
            {slide.name}
          </p>
          <Line wait={700}>
            <Ticker value={slide.days} wait={700} className="font-semibold" />{" "}
            {slide.days === 1 ? "day" : "days"} out together
          </Line>
          <Tagline wait={1200}>Every good send starts with a solid catch (or a good spot).</Tagline>
          <div
            className={clsx(styles.up, "relative aspect-[3/1] w-full max-w-md")}
            style={delay(1400)}
          >
            <StoryArt art={SCENES.partner} />
          </div>
        </>
      );
    case "project":
      return (
        <>
          <Glyphs glyph="↻" />
          <Eyebrow>Still working on it</Eyebrow>
          <p
            className={clsx(styles.up, "font-display text-5xl leading-tight font-semibold")}
            style={delay(200)}
          >
            {slide.climbName}
          </p>
          <Line wait={400} className="text-2xl opacity-80">
            {slide.label}
          </Line>
          <div>
            <Big wait={700}>
              <Ticker value={slide.sessions} wait={700} />
            </Big>
            <Line wait={900}>sessions and counting</Line>
          </div>
          <Tagline wait={1400}>Putting this one on notice for {slide.nextYear}.</Tagline>
        </>
      );
    case "pump":
      return (
        <PumpSlide
          climbName={slide.climbName}
          label={slide.label}
          where={slide.where}
          rating={slide.rating}
          comment={slide.comment}
        />
      );
    case "outro":
      return <OutroSlide year={slide.year} onReplay={onReplay} onClose={onClose} extra={extra} />;
    default:
      return null;
  }
}
