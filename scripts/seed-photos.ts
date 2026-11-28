import type { DatabaseSync } from "node:sqlite";

/** Placeholder photos for local seed data. `pnpm seed` writes rows without
 * uploading anything, so each row stores `seed:` and a public image URL in
 * place of an R2 key; the Worker passes those through only on a local origin
 * (`seed_photo_url` in backend/domain/src/journal_photos.rs). */
const SHAPES = [
  { width: 1600, height: 1200 },
  { width: 1200, height: 1600 },
  { width: 1600, height: 900 },
  // Taller than 4:5, so rows crop it on screen while the lightbox shows it whole.
  { width: 900, height: 1600 },
  { width: 1600, height: 1600 },
] as const;

/** The development account's newest journal entries, newest first: one to
 * four photos each, covering the single photo and the strip. */
const OWN_PHOTO_COUNTS = [1, 2, 3, 4];

/** Demo-day entries from the social seed, keyed by climber number. Ascent
 * photos follow the send commentary audience: climber 2 keeps commentary to
 * themself, so the development account's feed shows that send without its
 * photo. Climber 3's journal is Only me, which hides their sessions but not
 * their send's photos. */
const DEMO_DAY_PHOTO_COUNTS: [number, number][] = [
  [1, 2],
  [2, 1],
  [3, 1],
  [6, 3],
];

/** The caller owns the transaction. Runs after the social and video seeds. */
export function seedJournalPhotos(db: DatabaseSync, viewerId: string): number {
  db.exec("DELETE FROM journal_photos WHERE object_key LIKE 'seed:%'");
  // The deletes queue their keys for R2, where nothing was ever stored.
  db.exec("DELETE FROM r2_pending_deletes WHERE object_key LIKE 'seed:%'");

  const insert = db.prepare(
    "INSERT INTO journal_photos (user_id, entry_id, object_key, position, width, height, bytes) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  let next = 0;
  let entries = 0;
  function attach(userId: string, entryId: number, count: number) {
    for (let position = 0; position < count; position += 1) {
      const { width, height } = SHAPES[next % SHAPES.length];
      next += 1;
      const url = `https://picsum.photos/seed/betabook-${next}/${width}/${height}`;
      insert.run(userId, entryId, `seed:${url}`, position, width, height, 250_000);
    }
    entries += 1;
  }

  const newest = db
    .prepare(
      "SELECT id FROM journal_entries WHERE user_id = ? ORDER BY entry_date DESC, id DESC LIMIT ?",
    )
    .all(viewerId, OWN_PHOTO_COUNTS.length) as { id: number }[];
  for (const [index, entry] of newest.entries()) {
    attach(viewerId, entry.id, OWN_PHOTO_COUNTS[index]);
  }

  const demoEntry = db.prepare(
    "SELECT j.id, j.user_id AS userId FROM journal_entries j JOIN user u ON u.id = j.user_id WHERE u.email = ? AND j.tags LIKE '%social-demo%' ORDER BY j.is_ascent DESC, j.id LIMIT 1",
  );
  for (const [number, count] of DEMO_DAY_PHOTO_COUNTS) {
    const entry = demoEntry.get(`climber${number}@example.com`) as
      | { id: number; userId: string }
      | undefined;
    // Small seeds may lack a climber or their demo day.
    if (entry) attach(entry.userId, entry.id, count);
  }

  // The newest day in the development account's feed, from the video seed:
  // climbers 6 and 3 send one climb, so photos appear above both videos.
  const sharedDay = db
    .prepare(
      "SELECT j.id, j.user_id AS userId FROM journal_entries j WHERE j.tags LIKE '%\"both-send\"%' AND j.is_ascent = 1 ORDER BY j.id",
    )
    .all() as { id: number; userId: string }[];
  for (const [index, entry] of sharedDay.entries()) {
    attach(entry.userId, entry.id, index === 0 ? 3 : 1);
  }
  return entries;
}
