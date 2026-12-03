# Year in review

## The recap

The year in review tells a climber's year as a series of chapters, at `/users/{id}/year/{year}`. It is owner-only; a link (below) is how anyone else sees it. The page shows one year, the recap year: last year until March 1, then this year (`recap_year` in `backend/domain/src/year_review.rs`, in the request's timezone). `/users/{id}/year` and any other year's URL move to it. It stands outside the Logbook and Progress workspaces, reached from its banner and journal card.

The Worker returns rows, not a recap. `GET /api/pages/users/{id}/year` and `GET /api/pages/year/{token}` read the owner's all-time sends, climb sessions and trips, plus the root-first path of every area they touch (`backend/db/src/year_review.rs`). New grades, new areas and return trips look back before the year, so the reads are not limited to it. Companion tags are read only for the year's sessions. The SPA builds the chapters with `buildYearInReview` (`frontend/src/lib/year-in-review/build.ts`), a pure function with its own tests, under the viewer's grade preferences.

The core chapters (the year at a glance, days outside, hardest sends and grade pyramids) always render. The rest appear when the year earns them, and the owner's page lists the hidden ones as next year's side quests. Thresholds live together in `YEAR_THRESHOLDS`. A grade pyramid shows a discipline only with more than three bars. Exploring new areas collapses each new branch of the area tree to its highest new area, then names it by the deepest area holding every climb visited under it.

## Banner and journal card

From Dec 1 to Jan 14 (`promoted_year`), an app-wide banner and a card on the owner's journal point to the recap while the year has a day out or a dated send. `GET /api/year-review/status` decides the window and counts the year in one cheap read, without the recap. The banner's dismissal is stored with feature announcements, as `year-in-review-{year}` through `dismissFeatureAnnouncement`, so it holds on every device; opening the recap dismisses it too. The journal card can't be dismissed. Set `YEAR_REVIEW_ALWAYS_OPEN=true` in `.dev.vars` to promote the recap every day while testing.

## Share links

A year link shows the recap to anyone holding it, signed in or not. `year_review_share_links` (migration 0067) holds one row per climber and year, keyed by a `lower(hex(randomblob(16)))` token that is the whole of `/year/{token}`. Like a [trip link](trips.md#share-links), every read puts the readable predicate in its own WHERE; `shared` resolves a token to hidden, expired or visible; renewing keeps a live token; `unshare` skips the write rate limit; a metadata handler runs the same predicate; and `/year/` is exempt from the terms gate.

A year link shares what its owner sees, so the owner's privacy doesn't enter into it. A private profile can create a link, and going private leaves live links working. This differs from trip, project and list links, which stop when a profile goes private.

A link stops when its year is no longer the recap year. The Worker works out the recap year in the request's timezone and passes it to every link read, so the owner's page, the share action and a reader all agree on their own clock. `share` caps the stored deadline at midnight starting March 1 of the next year on the owner's clock, converted to UTC, so the dialog shows when the link really stops and a link made late on February 28 isn't born expired. The dialog says so beside the expiry choice. Only the recap year can be shared; any stored year can be revoked. The preview uses the generic `/og/year-in-review.png`, naming no numbers.

The rows carry only what the recap shows. Sends and sessions go back before the year, because new grades, new areas and return trips compare against them, but only the year's sends keep their comments and only the year's sessions their companions. Earlier trips go out unnamed, since they only count return visits, and trips that haven't started aren't read.

The link shows the recap as the owner sees it, without the owner's actions, logging links or side quests. Unlike trip and project links, it includes Favourite partner, which names the friends the owner climbed with most, so the dialog leaves out the usual "Climbers you tagged aren't named" note. The share dialog says so before a link exists: `YEAR_REVIEW_SHARE_SENTENCE` lists the stats, climbs, trips, send comments and "the friends you climbed with most", and must list anything added to the page. Trip and session ids are replaced with positions on a link.

## Sample data

`pnpm seed:year-review` gives the development account (or `--email`) a full 2026 with every chapter. It runs once per account, so check three things first:

- **The year is fixed at 2026** (`YEAR` in `scripts/seed-year-review.ts`). From March 1, 2027 the recap shows 2027, so change `YEAR` before seeding a later recap.
- **Favourite partner needs accepted friends.** Partners are tagged from the account's friends, and an account with none gets no partner card. Adding a friend later doesn't help, because the script won't run twice.
- **It needs regions the account hasn't climbed in.** After a full `pnpm seed`, the development account has sends everywhere, and the script stops with "Not enough untouched regions". Pass `--email` for a seeded climber with few sends instead (`climber35@example.com` works).
