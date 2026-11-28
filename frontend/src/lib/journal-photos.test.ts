import { expect, it } from "vitest";

import { uploadSize } from "./journal-photos";

it("shrinks the longer side to 2048 pixels and keeps the shape", () => {
  expect(uploadSize(4032, 3024)).toEqual({ width: 2048, height: 1536 });
  expect(uploadSize(3024, 4032)).toEqual({ width: 1536, height: 2048 });
  expect(uploadSize(8000, 10)).toEqual({ width: 2048, height: 3 });
});

it("never enlarges a photo that is already small enough", () => {
  expect(uploadSize(1200, 900)).toEqual({ width: 1200, height: 900 });
  expect(uploadSize(2048, 2048)).toEqual({ width: 2048, height: 2048 });
});
