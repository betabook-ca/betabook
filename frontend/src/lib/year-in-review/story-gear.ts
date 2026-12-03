/**
 * Climbing gear drawn behind the story cards: silhouettes as SVG path data,
 * shared by the web player (inline SVG) and the video (canvas Path2D), so
 * both draw the same gear in the same places. Each part fills on its own
 * with the even-odd rule, so a shape's inner outlines are its holes.
 */

export type GearMotion = "float" | "swing";

export type Gear = {
  name: "shoe" | "quickdraw" | "nut" | "cam" | "brush";
  /** The path's own box. */
  width: number;
  height: number;
  parts: string[];
  motion: GearMotion;
};

/** Moves every "x y" pair in a path made of M, C, L and Z commands. */
function mapPoints(path: string, move: (x: number, y: number) => [number, number]) {
  return path.replaceAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x: string, y: string) =>
    move(Number(x), Number(y)).join(" "),
  );
}

/** An offset-D carabiner with its gate as a thin bar on the right, nose at
 * the top; a quickdraw's bottom one is the same flipped end to end. */
const CARABINER = [
  "M62 20 C64 10 58 4 50 4 L20 4 C10 4 5 12 8 20 L22 70 C24 78 34 80 40 72",
  "L36 66 C33 70 30 70 29 66 L15 20 C14 15 16 12 21 12 L49 12 C53 12 55 15 54 20 Z",
].join(" ");
const GATE = "M55 21 L59 23 L40 71 L37 69 Z";
const flip = (path: string) => mapPoints(path, (x, y) => [x, 200 - y]);

/** A circle as a closed path, centred at (cx, cy). */
function circle(cx: number, cy: number, r: number) {
  return `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
}

/** The cam's lightening holes, round the rim of its head. */
const CAM_HOLES = [-165, -138, -111, -69, -42, -15]
  .map((degrees) => {
    const angle = (degrees * Math.PI) / 180;
    const x = 50 + Math.cos(angle) * 31;
    const y = 62 + Math.sin(angle) * 31;
    return circle(Number(x.toFixed(1)), Number(y.toFixed(1)), 6.5);
  })
  .join(" ");

export const GEAR: Gear[] = [
  {
    name: "shoe",
    width: 160,
    height: 76,
    motion: "float",
    // A climbing shoe, toe right and turned down: the heel tab's loop, the
    // rand along the sole and the gaps beside three straps are cut out.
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
  {
    name: "quickdraw",
    width: 70,
    height: 200,
    motion: "swing",
    // Two carabiners on a dogbone; it hangs from the top one and swings.
    parts: [
      CARABINER,
      GATE,
      "M29 62 L43 62 C45 62 46 63 46 65 L44 135 C44 137 43 138 41 138 L29 138 C27 138 26 137 26 135 L26 65 C26 63 27 62 29 62 Z",
      flip(CARABINER),
      flip(GATE),
    ],
  },
  {
    name: "nut",
    width: 60,
    height: 150,
    motion: "float",
    // A wired nut: the curved wedge with the cable showing through its
    // window, the cable, the swage and the loop.
    parts: [
      "M6 4 L54 4 C50 18 48 32 46 48 L14 48 C12 32 10 18 6 4 Z M19 12 L41 12 C39 22 38 31 37 40 L23 40 C22 31 21 22 19 12 Z",
      "M26 12 L28.5 12 L28.5 40 L26 40 Z M31.5 12 L34 12 L34 40 L31.5 40 Z",
      "M28.5 48 L31.5 48 L31.5 102 L28.5 102 Z",
      "M27 100 L33 100 C34.5 100 35 101 35 102 L35 115 C35 116 34.5 117 33 117 L27 117 C25.5 117 25 116 25 115 L25 102 C25 101 25.5 100 27 100 Z",
      "M30 115 C38 123 40 135 36 142 C33 147 27 147 24 142 C20 135 22 123 30 115 Z M30 122 C35 128 36 135 33 140 C31 143 29 143 27 140 C24 135 25 128 30 122 Z",
    ],
  },
  {
    name: "cam",
    width: 100,
    height: 190,
    motion: "float",
    // A cam: the half-round head of lobes with its holes, the seam between
    // two lobes and the axle slot; the trigger wires, trigger and stem below.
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
  {
    name: "brush",
    width: 60,
    height: 170,
    motion: "float",
    // A chalk brush: a long handle with a gentle bend into the head, and the
    // bristles along one side, combed by cut lines.
    parts: [
      "M42 4 C47 4 49 8 47 13 C42 40 34 66 34 98 L36 160 C36 165 33 168 28 168 L22 168 C19 168 18 166 18 162 L18 104 C18 96 21 92 24 86 C28 62 34 36 37 10 C38 6 39 4 42 4 Z",
      [
        "M2 106 L19 104 L19 166 L3 164 Z",
        "M3 116 L17 115 L17 117 L3 118 Z M3 128 L17 127 L17 129 L3 130 Z",
        "M3 140 L17 139 L17 141 L3 142 Z M3 152 L17 151 L17 153 L3 154 Z",
      ].join(" "),
    ],
  },
];

/** Where each piece sits on a card: its centre as fractions of the card,
 * its width as a fraction of the card's width, and its resting tilt. The
 * gear keeps to the edges, clear of the text column. */
export const GEAR_SPOTS: Record<
  Gear["name"],
  { x: number; y: number; size: number; turn: number }
> = {
  quickdraw: { x: 0.86, y: 0.14, size: 0.11, turn: 0 },
  cam: { x: 0.88, y: 0.7, size: 0.17, turn: 16 },
  nut: { x: 0.12, y: 0.84, size: 0.1, turn: -14 },
  shoe: { x: 0.66, y: 0.92, size: 0.38, turn: -6 },
  brush: { x: 0.2, y: 0.1, size: 0.09, turn: -65 },
};

/** The pose of a piece `t` ms in, for the video; the web player animates the
 * same motions in CSS. Rotation in degrees, lift as a fraction of its height. */
export function gearPose(motion: GearMotion, t: number, offset: number) {
  const time = t + offset;
  if (motion === "swing") return { rotate: Math.sin(time / 1600) * 14, lift: 0 };
  return { rotate: Math.sin(time / 2500) * 6, lift: Math.sin(time / 2500) * 0.06 };
}
