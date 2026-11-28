import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import type { JournalPhoto, UserSendRow } from "@/lib/logbook-types";

import { UserSendLogRow } from "./climb-log-row";

const photo: JournalPhoto = {
  id: 1,
  width: 1600,
  height: 1200,
  url: "https://r2.example.test/owner/a.webp",
};
const send: UserSendRow = {
  id: 1,
  climbId: 2,
  climbName: "Cedar Arete",
  climbType: "boulder",
  climbGrade: 5,
  areaId: 3,
  areaName: "Granite Canyon",
  ascentStyle: "flash",
  dateSent: "2026-09-04",
  rating: 3,
  suggestedGrade: 5,
  gradeFeel: "solid",
  comment: null,
  videos: null,
  photos: [photo],
};
const alt = "Photo 1 of 1 from Cedar Arete, Sep 4, 2026";

it("shows the send's own photos", () => {
  render(<UserSendLogRow send={send} areaBreadcrumbs={{}} />);
  expect(screen.getByRole("img", { name: alt })).toHaveAttribute("src", photo.url);
});

it("shows the photos a trip page passes in place of the send's", () => {
  const fromTrip = { ...photo, id: 2, url: "https://r2.example.test/owner/trip.webp" };
  render(
    <UserSendLogRow send={{ ...send, photos: [] }} areaBreadcrumbs={{}} photos={[fromTrip]} />,
  );
  expect(screen.getByRole("img", { name: alt })).toHaveAttribute("src", fromTrip.url);
});
