/**
 * The art behind the story cards: silhouettes as SVG path data, and where
 * each card places them. The web player (inline SVG and CSS) and the video
 * (canvas Path2D and `artPose`) draw from the same data, so both show the
 * same art in the same places. Each part fills on its own with the even-odd
 * rule, so a shape's inner outlines are its holes.
 */

export type ArtMotion =
  | "still"
  | "float"
  | "swing"
  | "bump-right"
  | "bump-left"
  | "flash"
  | "burst"
  | "punch";

type Piece = {
  /** The path's own box. */
  width: number;
  height: number;
  parts: string[];
};

/** Moves every "x y" pair in a path made of M, C, L and Z commands. */
function mapPoints(path: string, move: (x: number, y: number) => [number, number]) {
  return path.replaceAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) =>
    move(Number(x), Number(y)).join(" "),
  );
}

const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** A circle as a closed path, centred at (cx, cy). */
function circle(cx: number, cy: number, r: number) {
  return `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
}

/** A star of `points` tips, alternating between two radii. */
function star(cx: number, cy: number, outer: number, inner: number, points: number, turn = 0) {
  const corners = Array.from({ length: points * 2 }, (_, k) => {
    const angle = turn - Math.PI / 2 + (k * Math.PI) / points;
    const radius = k % 2 === 0 ? outer : inner;
    return point(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
  });
  return `M${corners.join(" L")} Z`;
}

/** Rays of a little burst round (cx, cy). */
function rays(cx: number, cy: number, from: number, to: number, count: number, width: number) {
  return Array.from({ length: count }, (_, k) => {
    const angle = (k * 2 * Math.PI) / count - Math.PI / 2;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const [nx, ny] = [-dy * (width / 2), dx * (width / 2)];
    const at = (r: number, side: number) => point(cx + dx * r + nx * side, cy + dy * r + ny * side);
    return `M${at(from, 1)} L${at(to, 1)} L${at(to, -1)} L${at(from, -1)} Z`;
  }).join(" ");
}

/** Dashes along a cubic curve, for a trail on a map. */
function dashes(curve: [number, number][], count: number, width: number) {
  const [p0, p1, p2, p3] = curve;
  const at = (t: number): [number, number] => {
    const u = 1 - t;
    const mix = (k: 0 | 1) =>
      u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k];
    return [mix(0), mix(1)];
  };
  return Array.from({ length: count }, (_, k) => {
    const [ax, ay] = at((2 * k) / (2 * count - 1));
    const [bx, by] = at((2 * k + 1) / (2 * count - 1));
    const length = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [(-(by - ay) / length) * (width / 2), ((bx - ax) / length) * (width / 2)];
    return `M${point(ax + nx, ay + ny)} L${point(bx + nx, by + ny)} L${point(bx - nx, by - ny)} L${point(ax - nx, ay - ny)} Z`;
  }).join(" ");
}

/** An offset-D carabiner with its gate as a thin bar on the right, nose at
 * the top; a quickdraw's bottom one is the same flipped end to end. */
const CARABINER = [
  "M62 20 C64 10 58 4 50 4 L20 4 C10 4 5 12 8 20 L22 70 C24 78 34 80 40 72",
  "L36 66 C33 70 30 70 29 66 L15 20 C14 15 16 12 21 12 L49 12 C53 12 55 15 54 20 Z",
].join(" ");
const GATE = "M55 21 L59 23 L40 71 L37 69 Z";
const flipY = (path: string) => mapPoints(path, (x, y) => [x, 200 - y]);

/** The cam's lightening holes, round the rim of its head. */
const CAM_HOLES = [-165, -138, -111, -69, -42, -15]
  .map((degrees) => {
    const angle = (degrees * Math.PI) / 180;
    const x = 50 + Math.cos(angle) * 31;
    const y = 62 + Math.sin(angle) * 31;
    return circle(Number(x.toFixed(1)), Number(y.toFixed(1)), 6.5);
  })
  .join(" ");

/** A fist seen from the side, knuckles to the right, with its wrist; the
 * gaps between its fingers are cut out. */
const FIST = [
  "M2 24 L46 21 L46 55 L2 52 Z",
  [
    "M44 10 C44 6 48 4 52 4 L84 4 C92 4 98 8 98 13 C98 18 95 20 92 20 C98 20 99 25 99 28",
    "C99 33 96 35 92 35 C98 35 99 40 99 43 C99 48 96 50 92 50 C98 50 99 55 99 58",
    "C99 63 95 66 88 66 L54 66 C47 66 42 61 42 54 Z",
    "M70 19 L92 19 L92 21 L70 21 Z M70 34 L92 34 L92 36 L70 36 Z M70 49 L92 49 L92 51 L70 51 Z",
  ].join(" "),
];
const flipX = (path: string) => mapPoints(path, (x, y) => [100 - x, y]);

export const PIECES = {
  // A climbing shoe, toe right and turned down: the heel tab's loop, the rand
  // along the sole and the gaps beside three straps are cut out.
  shoe: {
    width: 160,
    height: 76,
    parts: [
      [
        "M14 66 C4 58 4 44 12 34 L14 8 L22 8 L26 30 C40 36 56 34 66 26 L72 22",
        "C100 26 132 40 150 54 C158 60 156 68 146 69 C110 72 60 72 30 71 C22 71 16 69 14 66 Z",
        "M16 12 L20 12 L21 26 L17 26 Z",
        "M13 52 C60 56 110 54 147 56 L146 59 C110 57 60 59 13 55 Z",
        "M76 24 L80 25 L86 50 L82 50 Z M96 29 L100 31 L106 51 L102 51 Z",
        "M116 37 L120 39 L125 52 L121 52 Z",
      ].join(" "),
    ],
  },
  // Two carabiners on a dogbone.
  quickdraw: {
    width: 70,
    height: 200,
    parts: [
      CARABINER,
      GATE,
      "M29 62 L43 62 C45 62 46 63 46 65 L44 135 C44 137 43 138 41 138 L29 138 C27 138 26 137 26 135 L26 65 C26 63 27 62 29 62 Z",
      flipY(CARABINER),
      flipY(GATE),
    ],
  },
  // A wired nut: the curved wedge with the cable showing through its window,
  // the cable, the swage and the loop.
  nut: {
    width: 60,
    height: 150,
    parts: [
      "M6 4 L54 4 C50 18 48 32 46 48 L14 48 C12 32 10 18 6 4 Z M19 12 L41 12 C39 22 38 31 37 40 L23 40 C22 31 21 22 19 12 Z",
      "M26 12 L28.5 12 L28.5 40 L26 40 Z M31.5 12 L34 12 L34 40 L31.5 40 Z",
      "M28.5 48 L31.5 48 L31.5 102 L28.5 102 Z",
      "M27 100 L33 100 C34.5 100 35 101 35 102 L35 115 C35 116 34.5 117 33 117 L27 117 C25.5 117 25 116 25 115 L25 102 C25 101 25.5 100 27 100 Z",
      "M30 115 C38 123 40 135 36 142 C33 147 27 147 24 142 C20 135 22 123 30 115 Z M30 122 C35 128 36 135 33 140 C31 143 29 143 27 140 C24 135 25 128 30 122 Z",
    ],
  },
  // A cam: the half-round head of lobes with its holes, the seam between two
  // lobes and the axle slot; the trigger wires, trigger and stem below.
  cam: {
    width: 100,
    height: 190,
    parts: [
      [
        "M6 62 A44 44 0 0 1 94 62 Z",
        CAM_HOLES,
        "M49 18 C59 26 61 34 59 42 L62 42 C64 33 62 25 52 17 Z",
        "M41 47 L59 47 C62 47 64 49 64 52 C64 55 62 57 59 57 L41 57 C38 57 36 55 36 52 C36 49 38 47 41 47 Z",
      ].join(" "),
      "M32 62 L36 62 L52 92 L48 92 Z",
      "M64 62 L68 62 L52 92 L48 92 Z",
      "M41 84 L59 84 A3 3 0 0 1 59 90 L41 90 A3 3 0 0 1 41 84 Z",
      "M47 90 L53 90 L53 150 L56 156 L56 166 L53 172 L53 188 L47 188 L47 172 L44 166 L44 156 L47 150 Z",
    ],
  },
  // A chalk brush: a long handle with a gentle bend into the head, and the
  // bristles along one side, combed by cut lines.
  brush: {
    width: 60,
    height: 170,
    parts: [
      "M42 4 C47 4 49 8 47 13 C42 40 34 66 34 98 L36 160 C36 165 33 168 28 168 L22 168 C19 168 18 166 18 162 L18 104 C18 96 21 92 24 86 C28 62 34 36 37 10 C38 6 39 4 42 4 Z",
      [
        "M2 106 L19 104 L19 166 L3 164 Z",
        "M3 116 L17 115 L17 117 L3 118 Z M3 128 L17 127 L17 129 L3 130 Z",
        "M3 140 L17 139 L17 141 L3 142 Z M3 152 L17 151 L17 153 L3 154 Z",
      ].join(" "),
    ],
  },
  // A double-lined lightning bolt with a spark at each end.
  lightning: {
    width: 170,
    height: 175,
    parts: [
      "M26.3 14.5 L115.0 84.9 L97.7 95.5 L150.9 147.0 L141.1 157.0 L74.3 92.5 L93.0 83.1 L17.7 25.5 Z M23.6 18.0 L108.1 84.3 L90.3 94.6 L147.8 150.1 L144.2 153.9 L81.7 93.4 L99.9 83.7 L20.4 22.0 Z",
      star(22, 20, 18, 7, 7, 0.3),
      star(146, 152, 15, 6, 7, 0.1),
    ],
  },
  // A heart, for the home crag.
  heart: {
    width: 100,
    height: 90,
    parts: [
      "M50 86 C50 86 4 58 4 28 C4 14 15 4 28 4 C38 4 46 10 50 18 C54 10 62 4 72 4 C85 4 96 14 96 28 C96 58 50 86 50 86 Z",
    ],
  },
  // A map pin with its hole.
  pin: {
    width: 60,
    height: 80,
    parts: [
      `M30 78 C30 78 4 46 4 28 C4 13 16 2 30 2 C44 2 56 13 56 28 C56 46 30 78 30 78 Z ${circle(30, 28, 10)}`,
    ],
  },
  // A compass rose: the ring, the four long points and four short ones.
  compass: {
    width: 100,
    height: 100,
    parts: [
      `${circle(50, 50, 40)} ${circle(50, 50, 36)}`,
      star(50, 50, 48, 7, 4),
      star(50, 50, 28, 6, 4, Math.PI / 4),
    ],
  },
  // Two peaks, with a zigzag snowline cut across each.
  peaks: {
    width: 160,
    height: 90,
    parts: [
      [
        "M2 88 L54 22 L76 50 L104 10 L158 88 Z",
        "M94 30 L99 35 L104 30 L109 35 L114 30 L115 32 L109 38 L104 33 L99 38 L93 32 Z",
        "M44 38 L49 43 L54 38 L59 43 L64 38 L65 40 L59 46 L54 41 L49 46 L43 40 Z",
      ].join(" "),
    ],
  },
  // A dashed trail winding down the map, ending at an X.
  trail: {
    width: 70,
    height: 180,
    parts: [
      dashes(
        [
          [34, 4],
          [74, 50],
          [-6, 110],
          [34, 150],
        ],
        9,
        4,
      ),
      "M27 158 L31 158 L35 164 L39 158 L43 158 L37 167 L43 176 L39 176 L35 170 L31 176 L27 176 L33 167 Z",
    ],
  },
  // A camper van with a crash pad strapped to the roof.
  van: {
    width: 160,
    height: 90,
    parts: [
      [
        "M8 70 L8 30 C8 20 14 14 24 14 L110 14 C120 14 126 18 132 26 L150 48 C154 52 156 56 156 62 L156 70 Z",
        "M20 24 L48 24 L48 44 L20 44 Z M56 24 L90 24 L90 44 L56 44 Z M100 24 L118 24 L134 44 L100 44 Z",
      ].join(" "),
      "M28 3 L92 3 L92 11 L28 11 Z",
      `${circle(40, 74, 13)} ${circle(40, 74, 5)}`,
      `${circle(124, 74, 13)} ${circle(124, 74, 5)}`,
    ],
  },
  // A duffel bag: its handle and a zip across the top.
  duffel: {
    width: 110,
    height: 70,
    parts: [
      "M36 16 C36 2 74 2 74 16 L68 16 C68 8 42 8 42 16 Z",
      "M26 14 L84 14 C90 14 96 18 96 24 L100 60 C100 64 96 66 92 66 L18 66 C14 66 10 64 10 60 L14 24 C14 18 20 14 26 14 Z M20 28 L90 28 L90 31 L20 31 Z",
    ],
  },
  // An airplane seen from below, nose up.
  plane: {
    width: 120,
    height: 120,
    parts: [
      "M60 4 C66 4 68 12 68 20 L68 46 L114 70 L114 80 L68 66 L68 94 L82 106 L82 114 L60 108 L38 114 L38 106 L52 94 L52 66 L6 80 L6 70 L52 46 L52 20 C52 12 54 4 60 4 Z",
    ],
  },
  // Fists for the partner card: one pointing right, one left.
  "fist-right": { width: 100, height: 70, parts: FIST },
  "fist-left": { width: 100, height: 70, parts: FIST.map(flipX) },
  // A flame, its inner tongue cut out.
  flame: {
    width: 80,
    height: 110,
    parts: [
      [
        "M40 4 C46 22 64 30 70 52 C76 76 62 104 40 106 C18 104 4 86 10 62 C14 48 24 42 26 30",
        "C34 38 34 46 34 50 C40 40 42 24 40 4 Z",
        "M40 60 C46 70 54 76 52 88 C50 96 46 100 40 100 C33 100 28 94 30 86 C32 78 38 72 40 60 Z",
      ].join(" "),
    ],
  },
  // A crown: three points tipped with balls, a band and a jewel.
  crown: {
    width: 120,
    height: 88,
    parts: [
      `M10 80 L6 26 L34 48 L60 14 L86 48 L114 26 L110 80 Z M14 66 L106 66 L106 71 L14 71 Z ${circle(60, 50, 6)}`,
      circle(6, 20, 6),
      circle(60, 8, 7),
      circle(114, 20, 6),
    ],
  },
  // A fist punched toward the viewer: four knuckles along the top, the gaps
  // between fingers cut out.
  "fist-front": {
    width: 94,
    height: 100,
    parts: [
      [
        "M10 40 C10 30 14 24 19 24 C24 24 28 30 28 34 C28 26 32 20 37 20 C42 20 46 26 46 30",
        "C46 24 50 18 55 18 C60 18 64 24 64 30 C64 26 68 22 73 22 C78 22 82 28 82 36",
        "L84 70 C84 86 72 96 52 96 L36 96 C20 96 10 86 10 70 Z",
        "M27 36 L29.5 36 L29.5 56 L27 56 Z M45 32 L47.5 32 L47.5 56 L45 56 Z M63 32 L65.5 32 L65.5 56 L63 56 Z",
      ].join(" "),
    ],
  },
  // The little burst where the fists meet.
  spark: { width: 40, height: 40, parts: [rays(20, 20, 9, 19, 8, 3.5)] },
} satisfies Record<string, Piece>;

type ArtPiece = keyof typeof PIECES;

/** One piece on a card: its centre as fractions of the card, its width as a
 * fraction of the card's width, its resting tilt in degrees and its opacity.
 * `phase` (ms) shifts where in its motion the piece starts. */
export type Placement = {
  piece: ArtPiece;
  x: number;
  y: number;
  size: number;
  turn: number;
  motion: ArtMotion;
  opacity: number;
  phase: number;
};

type Spot = Omit<Placement, "opacity" | "phase"> & Partial<Pick<Placement, "opacity" | "phase">>;
const place = (spots: Spot[]): Placement[] =>
  spots.map((spot, index) => ({ opacity: 0.15, phase: index * 1700, ...spot }));

/** Gear keeps to the edges, clear of the text column; the pieces along the
 * bottom are fainter, so a card's closing line stays crisp over them. */
const GEAR: Spot[] = [
  { piece: "quickdraw", x: 0.86, y: 0.14, size: 0.11, turn: 0, motion: "swing" },
  { piece: "cam", x: 0.88, y: 0.7, size: 0.17, turn: 16, motion: "float" },
  { piece: "nut", x: 0.08, y: 0.91, size: 0.09, turn: -14, motion: "float", opacity: 0.1 },
  { piece: "shoe", x: 0.7, y: 0.955, size: 0.34, turn: -6, motion: "float", opacity: 0.1 },
  { piece: "brush", x: 0.2, y: 0.1, size: 0.09, turn: -65, motion: "float" },
];

export type ArtScene =
  | "gear"
  | "rampage"
  | "grades"
  | "explore"
  | "home"
  | "trip"
  | "partner"
  | "partner-heart";

export const SCENES: Record<ArtScene, Placement[]> = {
  gear: place(GEAR),
  // The big cards: no gear, only a bolt, a flame, a crown and a fist punched
  // toward the viewer, with a burst behind it as it lands.
  rampage: place([
    { piece: "crown", x: 0.84, y: 0.13, size: 0.2, turn: 12, motion: "float" },
    { piece: "lightning", x: 0.8, y: 0.33, size: 0.3, turn: 0, motion: "flash", opacity: 0.35 },
    { piece: "flame", x: 0.12, y: 0.9, size: 0.14, turn: -8, motion: "float", opacity: 0.12 },
    { piece: "spark", x: 0.82, y: 0.88, size: 0.3, turn: 0, motion: "burst", phase: 0 },
    {
      piece: "fist-front",
      x: 0.82,
      y: 0.88,
      size: 0.2,
      turn: -10,
      motion: "punch",
      phase: 0,
      opacity: 0.12,
    },
  ]),
  grades: place([
    { piece: "crown", x: 0.84, y: 0.12, size: 0.2, turn: 12, motion: "float" },
    { piece: "lightning", x: 0.55, y: 0.13, size: 0.2, turn: 0, motion: "flash", opacity: 0.3 },
    { piece: "flame", x: 0.12, y: 0.9, size: 0.14, turn: -8, motion: "float", opacity: 0.12 },
    { piece: "spark", x: 0.8, y: 0.9, size: 0.3, turn: 0, motion: "burst", phase: 0 },
    {
      piece: "fist-front",
      x: 0.8,
      y: 0.9,
      size: 0.2,
      turn: -10,
      motion: "punch",
      phase: 0,
      opacity: 0.12,
    },
  ]),
  explore: place([
    { piece: "compass", x: 0.82, y: 0.13, size: 0.24, turn: 12, motion: "float" },
    { piece: "trail", x: 0.55, y: 0.13, size: 0.11, turn: -90, motion: "still" },
    { piece: "pin", x: 0.13, y: 0.9, size: 0.11, turn: -8, motion: "float", opacity: 0.1 },
    { piece: "peaks", x: 0.68, y: 0.95, size: 0.44, turn: 0, motion: "still", opacity: 0.1 },
  ]),
  home: place([
    { piece: "heart", x: 0.82, y: 0.13, size: 0.22, turn: 0, motion: "float" },
    { piece: "pin", x: 0.13, y: 0.9, size: 0.11, turn: -8, motion: "float", opacity: 0.1 },
    { piece: "peaks", x: 0.68, y: 0.95, size: 0.44, turn: 0, motion: "still", opacity: 0.1 },
  ]),
  // Behind the partner card, with the fist bump under its text.
  "partner-heart": place([
    { piece: "heart", x: 0.82, y: 0.13, size: 0.22, turn: 0, motion: "float" },
  ]),
  trip: place([
    { piece: "plane", x: 0.82, y: 0.12, size: 0.18, turn: 40, motion: "float" },
    { piece: "trail", x: 0.55, y: 0.13, size: 0.11, turn: -90, motion: "still" },
    { piece: "duffel", x: 0.15, y: 0.92, size: 0.16, turn: -6, motion: "float", opacity: 0.1 },
    { piece: "van", x: 0.68, y: 0.94, size: 0.38, turn: 0, motion: "float", opacity: 0.1 },
  ]),
  // The partner card's fists bump in a 3:1 strip under its text, so the
  // whole card centres as one block; a spark where they meet.
  partner: place([
    { piece: "fist-right", x: 0.32, y: 0.5, size: 0.3, turn: 0, motion: "bump-right", phase: 0 },
    { piece: "fist-left", x: 0.68, y: 0.5, size: 0.3, turn: 0, motion: "bump-left", phase: 0 },
    { piece: "spark", x: 0.5, y: 0.5, size: 0.12, turn: 0, motion: "burst", phase: 0 },
  ]),
};

/** The cover is a short strip: two small pieces in its corners, clear of the
 * title. */
export const COVER_ART: Placement[] = place([
  { piece: "cam", x: 0.95, y: 0.22, size: 0.09, turn: 18, motion: "float" },
  { piece: "nut", x: 0.55, y: 0.95, size: 0.035, turn: -14, motion: "float" },
]);

/** A value along keyframes `[at, value]`, eased between stops when `ease`. */
function track(stops: [number, number][], p: number, ease = false) {
  for (let k = 1; k < stops.length; k += 1) {
    const [a, from] = stops[k - 1];
    const [b, to] = stops[k];
    if (p <= b) {
      const local = b === a ? 1 : (p - a) / (b - a);
      const shaped = ease ? local * local * (3 - 2 * local) : local;
      return from + (to - from) * shaped;
    }
  }
  return stops.at(-1)?.[1] ?? 0;
}

/** Keyframes shared with the CSS in story-player.module.css. */
const BUMP_MS = 1600;
const FLASH_MS = 3000;
const BUMP: [number, number][] = [
  [0, -0.06],
  [0.4, 0.07],
  [0.5, 0.07],
  [1, -0.06],
];
const FLASH: [number, number][] = [
  [0, 1],
  [0.45, 1],
  [0.47, 2.5],
  [0.5, 0.8],
  [0.53, 2.2],
  [0.57, 1],
  [1, 1],
];
const PUNCH: [number, number][] = [
  [0, 0.85],
  [0.4, 1.12],
  [0.5, 1.12],
  [1, 0.85],
];
const BURST_ALPHA: [number, number][] = [
  [0, 0],
  [0.36, 0],
  [0.42, 1],
  [0.54, 1],
  [0.62, 0],
  [1, 0],
];
const BURST_SCALE: [number, number][] = [
  [0, 0.4],
  [0.36, 0.4],
  [0.42, 1.1],
  [0.54, 1],
  [0.62, 1.2],
  [1, 1.2],
];

/** The pose of a piece `t` ms in, for the video. Rotation in degrees; lift
 * as a fraction of its height and shift as a fraction of its width; alpha
 * and scale multiply its resting opacity and size. */
export function artPose(motion: ArtMotion, t: number, phase: number) {
  const time = t + phase;
  const pose = { rotate: 0, lift: 0, shift: 0, alpha: 1, scale: 1 };
  const cycle = (ms: number) => (((time % ms) + ms) % ms) / ms;
  if (motion === "float") {
    pose.rotate = Math.sin(time / 2500) * 6;
    pose.lift = Math.sin(time / 2500) * 0.06;
  } else if (motion === "swing") pose.rotate = Math.sin(time / 1600) * 14;
  else if (motion === "bump-right") pose.shift = track(BUMP, cycle(BUMP_MS), true);
  else if (motion === "bump-left") pose.shift = -track(BUMP, cycle(BUMP_MS), true);
  else if (motion === "flash") pose.alpha = track(FLASH, cycle(FLASH_MS));
  else if (motion === "punch") pose.scale = track(PUNCH, cycle(BUMP_MS), true);
  else if (motion === "burst") {
    pose.alpha = track(BURST_ALPHA, cycle(BUMP_MS));
    pose.scale = track(BURST_SCALE, cycle(BUMP_MS));
  }
  return pose;
}
