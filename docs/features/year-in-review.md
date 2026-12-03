# Year in review

## The recap

The year in review tells a climber's year as a series of chapters, at `/users/{id}/year/{year}`. It is owner-only; a link (below) is how anyone else sees it. The page shows one year, the recap year: last year until March 1, then this year (`recap_year` in `backend/domain/src/year_review.rs`, in the request's timezone). `/users/{id}/year` and any other year's URL move to it. It stands outside the Logbook and Progress workspaces, reached from its banner and journal card.

The Worker returns rows, not a recap. `GET /api/pages/users/{id}/year` and `GET /api/pages/year/{token}` read the owner's all-time sends, climb sessions and trips, plus the root-first path of every area they touch (`backend/db/src/year_review.rs`). New grades, new areas and return trips look back before the year, so the reads are not limited to it. Companion tags are read only for the year's sessions. The SPA builds the chapters with `buildYearInReview` (`frontend/src/lib/year-in-review/build.ts`), a pure function with its own tests, under the viewer's grade preferences.

The core chapters (the year at a glance, days outside, hardest sends and grade pyramids) always render. The rest appear when the year earns them, and the owner's page lists the hidden ones as next year's side quests. Thresholds live together in `YEAR_THRESHOLDS`. A grade pyramid shows a discipline only with more than three bars. Exploring new areas collapses each new branch of the area tree to its highest new area, then names it by the deepest area holding every climb visited under it.

## Banner and journal card

From Dec 1 to Jan 14 (`promoted_year`), an app-wide banner and a card on the owner's journal point to the recap while the year has a day out or a dated send. `GET /api/year-review/status` decides the window and counts the year in one cheap read, without the recap. The banner's dismissal is stored with feature announcements, as `year-in-review-{year}` through `dismissFeatureAnnouncement`, so it holds on every device; opening the recap dismisses it too. The journal card can't be dismissed. Set `YEAR_REVIEW_ALWAYS_OPEN=true` in `.dev.vars` to promote the recap every day while testing.

## Share links

A year link shows the recap to anyone holding it, signed in or not. `year_review_share_links` (migration 0067) holds one row per climber and year, keyed by a `lower(hex(randomblob(16)))` token that is the whole of `/year/{token}`. It follows the [trip link](trips.md#share-links) rules: the readable predicate (live, owner not private) inside every read; `shared` resolving a token to hidden, expired or visible; `share` checking privacy inside the INSERT and keeping a live token when renewing; `unshare` without the write rate limit; `year_review_share_revoke_on_private` deleting every row when a profile goes private; a metadata handler running the same predicate; and a `/year/` terms exemption.

Two rules are its own. A link stops when its year is no longer the recap year: the predicate compares `link.year` with the recap year by the database clock, and `share` stores a deadline no later than March 1 of the next year (`link_rollover`), so the dialog shows when the link really stops. Only the recap year can be shared; any stored year can be revoked. The preview uses the generic `/og/year-in-review.png`, naming no numbers.

The link shows the recap as the owner sees it, without the owner's actions, logging links or side quests. Unlike trip and project links, it includes Favourite partner, which names the friends the owner climbed with most. The share dialog says so before a link exists: `YEAR_REVIEW_SHARE_SENTENCE` lists the stats, climbs, trips, send comments and "the friends you climbed with most", and must list anything added to the page. Trip and session ids are replaced with positions on a link.

## Sample data

`pnpm seed:year-review` gives the development account (or `--email`) a full current year with every chapter. It runs once per account.
