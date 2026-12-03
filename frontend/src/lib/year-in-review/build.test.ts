import { describe, expect, it } from "vitest";

import { BOULDER_HUECO, DEFAULT_GRADE_PREFERENCES } from "@/lib/grades";

import { buildYearInReview } from "./build";
import { commonAncestor, homeArea } from "./places";
import { busiestMonthLine, hardestHeadline, storyDate, storySlides, voiceOf } from "./story";
import type { YearAreaMap, YearReviewInput, YearSendRow, YearSessionRow } from "./types";

/** Canada(1) › BC(2) › Squamish(3) › Grand Wall(4) / Chief(5); Ontario(6) › Lion's Head(7). */
const AREAS: YearAreaMap = new Map([
  [1, { name: "Canada", path: [1] }],
  [2, { name: "BC", path: [1, 2] }],
  [3, { name: "Squamish", path: [1, 2, 3] }],
  [4, { name: "Grand Wall", path: [1, 2, 3, 4] }],
  [5, { name: "Chief", path: [1, 2, 3, 5] }],
  [6, { name: "Ontario", path: [1, 6] }],
  [7, { name: "Lion's Head", path: [1, 6, 7] }],
  [8, { name: "Italy", path: [8] }],
  [9, { name: "Arco", path: [8, 9] }],
]);

/** Boulder ordinals print through the Hueco table (0 is VB). */
const V = (ordinal: number) => BOULDER_HUECO[ordinal];

let nextClimb = 100;
function send(date: string | null, grade: number, props: Partial<YearSendRow> = {}): YearSendRow {
  nextClimb += 1;
  return {
    climbId: nextClimb,
    climbName: `Climb ${nextClimb}`,
    climbType: "boulder",
    grade,
    areaId: 4,
    ascentStyle: "redpoint",
    dateSent: date,
    rating: 4,
    comment: null,
    ratingSum: 4,
    ratingCount: 1,
    ...props,
  };
}

let nextEntry = 1;
function session(date: string, props: Partial<YearSessionRow> = {}): YearSessionRow {
  nextEntry += 1;
  return {
    id: nextEntry,
    climbId: 900,
    climbName: "The Project",
    climbType: "boulder",
    climbGrade: 9,
    areaId: 4,
    entryDate: date,
    sent: false,
    isAscent: false,
    companions: [],
    ...props,
  };
}

function build(input: Partial<YearReviewInput>) {
  return buildYearInReview(
    { year: 2026, today: "2026-12-15", sends: [], sessions: [], trips: [], areas: AREAS, ...input },
    DEFAULT_GRADE_PREFERENCES,
  );
}

describe("hardest sends", () => {
  it("caps each list at three, ties sharing a rank and the earliest send first", () => {
    const sends = [7, 7, 6, 6, 6, 5].map((grade, index) => send(`2026-03-0${index + 1}`, grade));
    const review = build({ sends });
    const [boulder] = review.chapters.hardest.disciplines;
    expect(boulder.rows.map((row) => [row.rank, row.label, row.dateSent])).toEqual([
      [1, V(7), "2026-03-01"],
      [1, V(7), "2026-03-02"],
      [3, V(6), "2026-03-03"],
    ]);
    const flashes = [8, 8, 8, 8].map((grade, index) =>
      send(`2026-04-0${index + 1}`, grade, { ascentStyle: "flash" }),
    );
    const [flashed] = build({ sends: flashes }).chapters.flashes?.disciplines ?? [];
    expect(flashed.rows.map((row) => row.rank)).toEqual([1, 1, 1]);
  });

  it("is always present, with an undated-sends note when nothing in the year has a date", () => {
    const review = build({ sends: [send(null, 4), send("2024-05-01", 3)] });
    expect(review.chapters.hardest).toEqual({ disciplines: [], undated: 1 });
    expect(review.chapters.pyramids.disciplines).toEqual([]);
    expect(review.active).toBe(false);
  });
});

describe("grade pyramids", () => {
  it("shows only disciplines with more than three bars, gaps counted", () => {
    const boulders = [3, 3, 6].map((grade, index) => send(`2026-05-0${index + 1}`, grade));
    const sport = [10, 11, 12].map((grade, index) =>
      send(`2026-06-0${index + 1}`, grade, { climbType: "sport" }),
    );
    const { disciplines } = build({ sends: [...boulders, ...sport] }).chapters.pyramids;
    expect(disciplines.map((entry) => [entry.type, entry.rows.map((row) => row.count)])).toEqual([
      ["boulder", [1, 0, 0, 2]],
    ]);
  });
});

describe("places", () => {
  it("finds the deepest shared area, or none across roots", () => {
    expect(
      commonAncestor([
        [1, 2, 3, 4],
        [1, 2, 3, 5],
      ]),
    ).toBe(3);
    expect(commonAncestor([[1, 2, 3, 4]])).toBe(4);
    expect(
      commonAncestor([
        [1, 2, 3, 4],
        [8, 9],
      ]),
    ).toBeNull();
  });

  it("descends into a child only while it holds half the days", () => {
    // BC holds 5 of 6 days, Squamish 5 of 5, and Grand Wall 3 of 5.
    expect(homeArea(AREAS, [4, 4, 4, 5, 5, 7], new Map())?.id).toBe(4);
    // Two walls with 2 days each: the walk stops at the crag above them.
    expect(homeArea(AREAS, [4, 4, 5, 5, 7, 7, 7, 3], new Map())?.id).toBe(3);
    // No child with 3+ days: the climber got around, and the walk stays at the root.
    const spread = homeArea(AREAS, [4, 4, 7, 7], new Map());
    expect(spread).toMatchObject({ id: 1, atRoot: true });
  });

  it("names the day's location from all its climbs", () => {
    const review = build({
      sends: [4, 5, 5, 5, 4].map((areaId, index) => send("2026-05-16", index + 1, { areaId })),
    });
    expect(review.chapters.boulderRampage?.place?.name).toBe("Squamish");
    // Grand Wall and Chief: each climb's own area counts once.
    expect(review.chapters.intro.areasVisited).toBe(2);
  });
});

describe("new ground", () => {
  it("lists first-visit areas by days there, collapsed and named where the climbing was", () => {
    const review = build({
      sends: [
        // Ontario was climbed before, so Canada isn't new; BC is, and every
        // BC climb was in Squamish, so that is its name.
        send("2025-06-01", 3, { areaId: 7 }),
        send("2026-03-01", 3, { areaId: 4 }),
        send("2026-03-02", 3, { areaId: 4 }),
        send("2026-03-03", 3, { areaId: 5 }),
        send("2026-04-01", 3, { areaId: 5 }),
        // Italy is a new root: its crag, Arco, counts instead.
        send("2026-08-01", 3, { areaId: 9 }),
        send("2026-08-02", 3, { areaId: 9 }),
        // A day back at a known area adds no new ground.
        send("2026-09-01", 3, { areaId: 7 }),
      ],
    });
    const ground = review.chapters.newGround;
    expect(ground?.firstVisits.map(({ place, days }) => [place.name, days])).toEqual([
      ["Squamish", 4],
      ["Arco", 2],
    ]);
    expect(ground?.areas).toBe(2);
    expect(ground?.firstVisits[0].place.trail).toEqual(["Canada", "BC", "Squamish"]);
  });

  it("stops naming at the split when a new area's climbs spread out", () => {
    const utah: YearAreaMap = new Map([
      [1, { name: "USA", path: [1] }],
      [2, { name: "Utah", path: [1, 2] }],
      [3, { name: "Joe's Valley", path: [1, 2, 3] }],
      [4, { name: "Moab", path: [1, 2, 4] }],
    ]);
    const sends = [send("2026-03-01", 3, { areaId: 3 }), send("2026-03-02", 3, { areaId: 4 })];
    const ground = build({ sends, areas: utah }).chapters.newGround;
    expect(ground?.firstVisits.map(({ place, days }) => [place.name, days])).toEqual([["Utah", 2]]);
  });

  it("keeps the five areas with the most days", () => {
    const many = new Map<number, { name: string; path: number[] }>([
      [1, { name: "Root", path: [1] }],
    ]);
    for (let index = 0; index < 7; index += 1) {
      many.set(index + 10, { name: `Crag ${index}`, path: [1, index + 10] });
    }
    const sends = Array.from({ length: 7 }, (_, index) =>
      Array.from({ length: index + 1 }, (_, day) =>
        send(`2026-0${index + 1}-${String(day + 1).padStart(2, "0")}`, 3, { areaId: index + 10 }),
      ),
    ).flat();
    const ground = build({ sends, areas: many }).chapters.newGround;
    expect(ground?.areas).toBe(7);
    expect(ground?.firstVisits.map(({ place }) => place.name)).toEqual([
      "Crag 6",
      "Crag 5",
      "Crag 4",
      "Crag 3",
      "Crag 2",
    ]);
  });
});

describe("rampages", () => {
  it("counts new sends and repeats of earlier sends, and tallies vPoints sent", () => {
    // V5 and V3 first ascents, plus repeats of a V4 and a V2 sent in 2025.
    const sends = [
      send("2025-04-01", 5, { climbId: 700 }),
      send("2025-04-01", 3, { climbId: 702 }),
      send("2026-05-16", 6),
      send("2026-05-16", 4),
      ...[12, 14, 16].map((grade) => send("2026-06-01", grade, { climbType: "sport", areaId: 7 })),
    ];
    const review = build({
      sends,
      sessions: [
        session("2026-05-16", { climbId: 700, climbGrade: 5, sent: true }),
        session("2026-05-16", { climbId: 702, climbGrade: 3, sent: true }),
        session("2026-06-01", { climbId: 600, climbType: "sport", sent: true }),
        // An unsent try never shows on a rampage.
        session("2026-05-16", { climbId: 701, climbGrade: 9 }),
      ],
    });
    const boulder = review.chapters.boulderRampage;
    expect(boulder).toMatchObject({ date: "2026-05-16", sends: 4 });
    // V5 + V3 + V4 + V2 = 14.
    expect(boulder?.vPoints).toBe(14);
    expect(boulder?.list.map((climb) => climb.label)).toEqual([V(6), V(5), V(4), V(3)]);
    expect(review.chapters.sportRampage).toMatchObject({ sends: 4, vPoints: null });
    expect(review.chapters.tradRampage).toBeNull();
  });

  it("needs four climbs sent in a day", () => {
    const review = build({ sends: [1, 2, 3].map((grade) => send("2026-05-16", grade)) });
    expect(review.chapters.boulderRampage).toBeNull();
  });
});

describe("weekday peak", () => {
  it("ranks weekdays by their average best send of the day", () => {
    // Three Tuesdays at V8, three Saturdays at V5, three Sundays at V2:
    // 2026-03-03, -10 and -17 are Tuesdays.
    const days = (start: number, weekdayOffset: number, grade: number) =>
      [0, 7, 14].map((week) =>
        send(`2026-03-${String(start + week + weekdayOffset).padStart(2, "0")}`, grade),
      );
    const sends = [...days(3, 0, 9), ...days(3, 4, 6), ...days(3, 5, 3)];
    const weekday = build({ sends }).chapters.calendar?.weekday;
    expect(weekday?.best).toEqual([2]);
    expect(weekday?.ranked.map((entry) => entry.weekday)).toEqual([2, 6, 0]);
    // Each weekday's score is the mid-rank of its sends: V8 (top third) 83, V5 50, V2 17.
    expect([2, 6, 0].map((day) => Math.round(weekday?.scores[day] ?? 0))).toEqual([83, 50, 17]);
  });
});

describe("trips", () => {
  it("groups this year's trips into highlights, each with its own trips", () => {
    const trip = (id: number, startDate: string, endDate: string) => ({
      id,
      name: `Trip ${id}`,
      startDate,
      endDate,
    });
    const review = build({
      trips: [
        trip(1, "2024-08-01", "2024-08-03"),
        trip(2, "2026-03-01", "2026-03-05"),
        trip(3, "2026-06-01", "2026-06-02"),
        trip(4, "2026-09-01", "2026-09-01"),
      ],
      sends: [
        send("2024-08-01", 3, { areaId: 9 }),
        // Two Squamish trips this year, the first the bigger one.
        ...["2026-03-01", "2026-03-02", "2026-03-03"].map((date) => send(date, 3, { areaId: 4 })),
        // Both walls, so this trip's location is Squamish, which contains
        // the first trip's Grand Wall. Sibling walls alone wouldn't group.
        send("2026-06-01", 3, { areaId: 4 }),
        send("2026-06-02", 3, { areaId: 5 }),
        // Back to Arco, first visited on the 2024 trip.
        send("2026-09-01", 3, { areaId: 9 }),
      ],
    });
    const trips = review.chapters.trips;
    expect(trips?.biggest?.id).toBe(2);
    expect(trips?.returnTrip).toMatchObject({ trip: { id: 4 }, visit: 2, firstYear: 2024 });
    expect(
      trips?.repeatedPlaces.map((group) => [group.name, group.trips.map((card) => card.id)]),
    ).toEqual([["Squamish", [2, 3]]]);
  });
});

describe("new grades", () => {
  it("counts only steps above every earlier send, including undated ones", () => {
    const sends = [
      send("2025-06-01", 5),
      send(null, 6),
      send("2026-02-01", 6),
      send("2026-04-01", 7),
    ];
    const steps = build({ sends }).chapters.newGrades?.disciplines[0].steps ?? [];
    expect(steps.map((step) => step.label)).toEqual([V(7)]);
  });

  it("ignores sends after the year when summing up its grades", () => {
    const sends = [send("2026-01-05", 3), send("2026-05-01", 5), send("2027-01-10", 8)];
    const [boulder] = build({ sends }).chapters.newGrades?.disciplines ?? [];
    expect(boulder.steps.map((step) => step.label)).toEqual([V(5)]);
    expect(boulder.firstYear).toEqual({ from: V(3), to: V(5) });
  });

  it("starts a first year from the best of its first month", () => {
    const sends = [send("2026-01-05", 1), send("2026-01-20", 3), send("2026-05-01", 5)];
    const [boulder] = build({ sends }).chapters.newGrades?.disciplines ?? [];
    expect(boulder.steps.map((step) => step.label)).toEqual([V(5)]);
    expect(boulder.firstYear).toEqual({ from: V(3), to: V(5) });
  });
});

describe("chapters that need data", () => {
  it("lists a got-away climb and hides partner days below three", () => {
    const pat = { id: "pat", name: "Pat", image: null };
    const review = build({
      sessions: [
        session("2026-03-01", { companions: [pat] }),
        session("2026-04-01", { companions: [pat] }),
      ],
    });
    expect(review.chapters.gotAway?.climbs).toMatchObject([
      { climbName: "The Project", sessions: 2 },
    ]);
    expect(review.chapters.partner).toBeNull();
    expect(review.missed.map((item) => item.id)).toContain("partner");
  });

  it("names the favourite partner and the next two by shared days", () => {
    const friend = (id: string) => ({ id, name: id, image: null });
    const days = (who: string, count: number) =>
      Array.from({ length: count }, (_, index) =>
        session(`2026-02-${String(index + 1).padStart(2, "0")}`, { companions: [friend(who)] }),
      );
    const review = build({
      sessions: [...days("Ana", 5), ...days("Ben", 3), ...days("Cam", 1), ...days("Dev", 2)],
    });
    expect(review.chapters.partner).toMatchObject({ partner: { id: "Ana" }, days: 5 });
    expect(
      review.chapters.partner?.runnersUp.map((entry) => [entry.partner.id, entry.days]),
    ).toEqual([
      ["Ben", 3],
      ["Dev", 2],
    ]);
  });

  it("lists up to three unsent climbs, most sessions first, sent ones excluded", () => {
    const tries = (climbId: number, dates: string[]) =>
      dates.map((date) => session(date, { climbId, climbName: `Project ${climbId}` }));
    const review = build({
      sends: [send("2026-09-01", 9, { climbId: 5 })],
      sessions: [
        ...tries(1, ["2026-02-01", "2026-03-01"]),
        ...tries(2, ["2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01"]),
        ...tries(3, ["2026-02-01", "2026-03-01", "2026-06-01"]),
        ...tries(4, ["2026-01-01", "2026-01-08"]),
        ...tries(5, ["2026-02-01", "2026-03-01", "2026-04-01"]),
        ...tries(6, ["2026-07-01"]),
      ],
    });
    // 5 was sent and 6 was tried once; 1 and 4 tie on sessions, 1 more recently.
    expect(review.chapters.gotAway?.climbs.map((climb) => climb.climbId)).toEqual([2, 3, 1]);
  });

  it("offers a rampage quest for a discipline with only repeats", () => {
    const review = build({
      sends: [send("2025-03-01", 12, { climbId: 800, climbType: "sport" })],
      sessions: [
        session("2026-03-01", { climbId: 800, climbType: "sport", sent: true }),
        session("2026-03-01", { climbId: 801, climbType: "sport", sent: true }),
      ],
    });
    expect(review.chapters.sportRampage).toBeNull();
    expect(review.missed.map((item) => item.id)).toContain("sport-rampage");
  });

  it("breaks sends down by style without counting repeats", () => {
    const styles = ["onsight", "flash", "flash", "redpoint", "redpoint"] as const;
    const sends = styles.map((ascentStyle, index) =>
      send(`2026-07-0${index + 1}`, 3, { ascentStyle }),
    );
    const repeats = [1, 2, 3].map((day) =>
      session(`2026-08-0${day}`, { climbId: 700 + day, sent: true, isAscent: false }),
    );
    const review = build({ sends, sessions: repeats });
    expect(review.chapters.styles?.disciplines).toEqual([
      { type: "boulder", onsight: 1, flash: 2, redpoint: 2 },
    ]);
  });

  it("puts at most three low-rated sends in not worth the pump, unrated excluded", () => {
    const sends = [1, 1, 2, 2, null, 3].map((rating, index) =>
      send(`2026-06-0${index + 1}`, 3, { rating }),
    );
    const climbs = build({ sends }).chapters.notWorthThePump?.climbs ?? [];
    expect(climbs.map((climb) => climb.rating)).toEqual([1, 1, 2]);
  });
});

describe("story slides", () => {
  it("has no cards for a year with nothing logged", () => {
    expect(storySlides(build({ sends: [send("2024-05-01", 3)] }))).toEqual([]);
  });

  it("plays only the chapters the year earned, biggest day first among rampages", () => {
    // Five problems on May 1 (a boulder rampage), four routes on May 2.
    const sends = [
      ...[3, 4, 5, 6, 7].map((grade) => send("2026-05-01", grade)),
      ...[10, 11, 12, 13].map((grade) => send("2026-05-02", grade, { climbType: "sport" })),
    ];
    const slides = storySlides(build({ sends }));
    expect(slides.map((slide) => slide.kind)).toEqual([
      "title",
      "days",
      "totals",
      "rampage",
      "hardest",
      "new-ground",
      "outro",
    ]);
    const rampage = slides.find((slide) => slide.kind === "rampage");
    expect(rampage?.kind === "rampage" && rampage.day.sends).toBe(5);
    const totals = slides.find((slide) => slide.kind === "totals");
    expect(totals?.kind === "totals" && totals.byDiscipline).toEqual([
      { type: "boulder", sends: 5 },
      { type: "sport", sends: 4 },
    ]);
    const hardest = slides.find((slide) => slide.kind === "hardest");
    expect(
      hardest?.kind === "hardest" && hardest.sends.map((top) => [top.type, top.climbName]),
    ).toEqual([
      ["boulder", sends[4].climbName],
      ["sport", sends[8].climbName],
    ]);
  });

  it("quotes a low-rated send the climber wrote about, beside an unfinished project", () => {
    const sends = [
      send("2026-06-01", 3, { rating: 1 }),
      send("2026-06-02", 3, { rating: 2, comment: "  Sandbagged and wet.  ", areaId: 4 }),
      ...[3, 4, 5, 6, 7].map((day) => send(`2026-06-0${day}`, 3)),
    ];
    const project = [8, 9].map((day) => session(`2026-07-0${day}`, { climbId: 900 }));
    const slides = storySlides(build({ sends, sessions: project }));
    expect(slides.map((slide) => slide.kind)).toEqual(expect.arrayContaining(["project", "pump"]));
    const pump = slides.find((slide) => slide.kind === "pump");
    expect(pump?.kind === "pump" && [pump.rating, pump.comment, pump.where]).toEqual([
      2,
      "Sandbagged and wet.",
      "Squamish › Grand Wall",
    ]);
  });

  it("unlocks each discipline's new grades, highest last", () => {
    const sends = [
      send("2025-05-01", 3),
      send("2026-04-01", 4, { climbName: "Step one" }),
      send("2026-06-01", 6, { climbName: "Step two", comment: " Finally! ", areaId: 5 }),
    ];
    const slides = storySlides(build({ sends }));
    const unlocked = slides.find((slide) => slide.kind === "new-grades");
    expect(
      unlocked?.kind === "new-grades" &&
        unlocked.disciplines.map((entry) => [entry.type, entry.steps.map((step) => step.label)]),
    ).toEqual([["boulder", [V(4), V(6)]]]);
    const top = unlocked?.kind === "new-grades" ? unlocked.disciplines[0].steps.at(-1) : null;
    expect([top?.comment, top?.where]).toEqual(["Finally!", "Squamish › Chief"]);
    expect(slides.map((slide) => slide.kind).indexOf("new-grades")).toBe(
      slides.map((slide) => slide.kind).indexOf("hardest") + 1,
    );
  });

  it("plays a big day only for bouldering", () => {
    const routes = [10, 11, 12, 13].map((grade) =>
      send("2026-05-02", grade, { climbType: "sport" }),
    );
    const review = build({ sends: routes });
    expect(review.chapters.sportRampage).not.toBeNull();
    expect(storySlides(review).map((slide) => slide.kind)).not.toContain("rampage");
  });
});

describe("story wording", () => {
  const you = voiceOf("Your");
  const sam = voiceOf("Sam Example's");

  it("names the busiest month's season", () => {
    expect(busiestMonthLine(2, "February", you)).toBe(
      "New year, same obsession. February was your peak.",
    );
    expect(busiestMonthLine(4, "April", sam)).toBe(
      "Winter training paid off—Sam Example broke out in April.",
    );
    expect(busiestMonthLine(7, "July", you)).toBe(
      "Chasing long days and late sunsets—July was peak season.",
    );
    expect(busiestMonthLine(9, "September", you)).toBe("Sendtember lived up to the hype.");
    expect(busiestMonthLine(10, "October", sam)).toBe(
      "Rocktober delivered—crisp temps and Sam Example's busiest month.",
    );
    expect(busiestMonthLine(12, "December", you)).toBe(
      "No off-season for you. December was a mad dash to the finish.",
    );
  });

  it("heads the hardest sends by how many disciplines they cover", () => {
    expect(hardestHeadline(3, 2026, you)).toBe("Your 2026 triple crown.");
    expect(hardestHeadline(3, 2026, sam)).toBe("Sam Example's 2026 triple crown.");
    expect(hardestHeadline(2, 2026, you)).toBe(
      "Double trouble: your hardest ticks across both disciplines.",
    );
    expect(hardestHeadline(1, 2026, you)).toBe("Laser-focused—your hardest tick of 2026.");
  });
});

it("writes story-card dates short enough to sit beside a climb's name", () => {
  expect(storyDate("2026-06-25")).toBe("Jun 25, '26");
  expect(storyDate("2027-01-01")).toBe("Jan 1, '27");
});

it("names the home crag right after the new areas", () => {
  const sends = [1, 2, 3].map((day) => send(`2026-05-0${day}`, 3, { areaId: 4 }));
  const slides = storySlides(build({ sends }));
  const kinds = slides.map((slide) => slide.kind);
  expect(kinds.indexOf("home")).toBe(kinds.indexOf("new-ground") + 1);
  expect(slides.find((slide) => slide.kind === "home")).toMatchObject({
    name: "Grand Wall",
    above: "BC › Squamish",
    days: 3,
    totalDays: 3,
    sends: 3,
  });
});

it("leaves the home crag out of the story when the days spread across a region", () => {
  const sends = [
    send("2026-05-01", 3, { areaId: 4 }),
    send("2026-05-02", 3, { areaId: 4 }),
    send("2026-05-03", 3, { areaId: 6 }),
    send("2026-05-04", 3, { areaId: 6 }),
  ];
  const review = build({ sends });
  expect(review.chapters.homeTurf?.spread).toBe(true);
  expect(storySlides(review).map((slide) => slide.kind)).not.toContain("home");
});
