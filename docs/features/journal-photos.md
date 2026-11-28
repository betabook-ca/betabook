# Journal photos

A climber can attach up to `MAX_JOURNAL_PHOTOS_PER_ENTRY` (4) photos to any journal entry they own: a session, a training entry, a repeat or an ascent. The ascent entry is the journal side of a send, so its photos are the send's photos; an undated send has no entry and no photos. Photos show inline under the note on journal rows, feed cards and every send row a signed-in member sees: the climb page's send list and the Sends tab (`ClimbSendRow.photos`, `UserSendRow.photos`, filled by `get_sends_for_climb` and `get_sends_for_user_page` only when there is a viewer), and member trip pages, where a send row takes its ascent entry's photos from the trip's entries (`TripDayItem.ascent`). An anonymized row on a climb's send list carries none. They appear nowhere else: not on the climb page's journal card, which shows only each entry's note, the project board or any share link.

Not built, by decision: climb-page galleries, a profile photo grid, captions, keeping originals, photos in imports and photos in the data export. Photos are deleted with the account.

**Before uploads open to everyone:** the terms of use need wording for user photos (bumping `TERMS_VERSION` makes every member re-accept), reports need an owner and a way to remove a photo or stop an account uploading (admin rights are area-scoped and a training photo has no area), and someone has to confirm whether Cloudflare's CSAM Scanning Tool covers objects served from R2's S3 endpoint, which presigned URLs use.

## Storage and limits

Each photo is one WebP of at most `JOURNAL_PHOTO_LONG_EDGE` (1600) pixels on its longer side, quality 80, in the `betabook-journal-photos` bucket under `{userId}/{random hex}.webp` (`backend/domain/src/journal_photos.rs`). No thumbnail is stored. At a typical 150–300 KB the R2 free tier's 10 GB holds roughly 40,000 photos.

| Limit                                        | Where it is enforced                                                                                             |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 4 photos per entry                           | `read_photo_selection`; a save replaces the entry's whole set, and D1 runs one batch at a time, so the cap holds |
| 30 uploads a month (`journal_photo_uploads`) | `reserve_upload`, before the Images transformation is spent; deleting a photo doesn't give the upload back       |
| 100 MB stored per account                    | the `insert_unattached` INSERT                                                                                   |
| A verified email                             | `upload_standing` before the transformation, and again in the INSERT                                             |
| 10 uploads a minute                          | `JOURNAL_PHOTO_RATE_LIMITER`                                                                                     |

There is no total storage ceiling: past the free tier's 10 GB, R2 costs $0.015 per GB-month, and the per-account limit already caps what one account can store.

The monthly cap keeps uploads inside the Images binding's 5,000 free transformations, which profile photos share. Every limit is checked inside the write that would pass it, so parallel uploads can't pass one together.

## Upload

The browser prepares every photo before it leaves the device (`prepareJournalPhoto` in `frontend/src/lib/journal-photo-canvas.ts`): `createImageBitmap(…, { imageOrientation: "from-image" })` turns it upright, an `OffscreenCanvas` scales it to a 2048-pixel long edge, and it is re-encoded as WebP at 0.9, or as JPEG where the browser can't encode WebP: Safari, iOS included, returns a PNG for a WebP request ([caniuse](https://caniuse.com/mdn-api_offscreencanvas_converttoblob_option_type_parameter_webp)), several times the size. Phone originals then fit the 3 MB upload limit, and EXIF data, GPS included, stays on the phone. Photos are prepared one at a time, because a decoded 12-megapixel bitmap is about 48 MB, and at most two upload at once. The canvas is sRGB, so very saturated Display P3 colours can come out slightly duller.

`uploadJournalPhoto` takes one multipart `photo` field, a WebP, JPEG or PNG whose header gives the exact size (`upload_dimensions`). The server asks the Images binding for exact dimensions (`stored_size`: never enlarged, aspect ratio kept) rather than trusting a fit mode, stores the result with `Cache-Control: private, max-age=7200, immutable`, and records it in `journal_photos` with `entry_id` null. It returns the photo's id, signed URL, size and, from the 25th upload of the month, how many uploads remain. When the re-encode, the R2 write or the INSERT fails, `release_upload` gives the month's upload back, so an outage doesn't spend the allowance.

An entry's create and update actions, and `updateSend` for an ascent, take the photos like companions and videos: `photo` ids plus a `photosChanged` marker, without which the stored photos are left alone. `build_photo_attach_stmts` makes the entry's photos exactly that list inside the entry's own D1 batch: it deletes the entry's photos that are no longer listed, attaches the listed ones that are the owner's and unattached, and a guard fails the batch if any listed photo isn't then on the entry. Photos show in upload order (`id`); there is no reordering. A new entry is named by `last_insert_rowid()`, so the statements insert no rows and run before the companion insert that uses it too.

## Cleanup

Photo rows cascade from their entry and from the account. Deleting a send keeps its ascent entry as a session (migration 0029), and the photos stay with it. The `journal_photos_queue_delete` trigger queues each deleted row's key in `journal_photo_deletes`, and the daily cron at 07:00 UTC (`DAILY_CLEANUP_CRON`) deletes photos left unattached for 7 days (a form closed without saving), then removes every queued object. A deleted photo can't be signed again, and URLs already handed out expire within two hours, so the object waiting for the cron is unreachable. Account deletion also lists and deletes the `{userId}/` prefix.

## Viewing

Photos are visible exactly where the entry's note is; see [visibility](visibility.md#journal-photos). Photos are fetched in their own statement, `visible_photos`, which also checks an ascent's commentary audience; adding that check to the feed's statement brought it close to D1's subquery limit. It starts from the listed entry ids and `(user, climb)` ascent pairs, so it reads photos through `journal_photos_entry_idx` and `journal_ascent_unique` rather than scanning `journal_photos`. Reads leave `JournalPhoto.url` empty and the Worker signs it before responding (`sign_entries`, `sign_feed`, `sign_climb_sends`, `sign_user_sends`): the database layer never holds credentials. The URL is an AWS Signature V4 presigned GET on `<account>.r2.cloudflarestorage.com`, signed with the read-only token OpenTofu creates for the bucket (`cloudflare_account_token.journal_photos_read`, copied into the `R2_PHOTO_ACCESS_KEY_ID` and `R2_PHOTO_SECRET_ACCESS_KEY` secrets) for the account in the `R2_ACCOUNT_ID` var, and the browser loads the photo straight from R2 with no Worker request or D1 read. The signature is the whole authorization. Without those secrets there is nothing to sign with: uploads are refused and responses leave uploaded photos out (`PhotoSigner`).

Every URL signed within one hour is identical (`PhotoUrlWindow`), so the browser cache serves repeat views, and each stays valid for one to two hours. The SPA's page cache forgets a result older than an hour so it never shows expired URLs, and a photo that fails to load triggers a page refresh, which signs fresh ones, at most once a minute. Presigned URLs can't use a custom domain, so there is no edge cache: a view the browser hasn't cached is one R2 read out of 10 million free a month.

Seed data stores `seed:` and a public placeholder URL instead of a key (`SEED_PHOTO_KEY_PREFIX`); the Worker passes those through only when the auth URL is local. See the [seed data reference](../../.agents/skills/betabook-dev/references/seed-data.md#photos).

## Form and display

`JournalPhotoPicker` (`frontend/src/components/journal/journal-photo-picker.tsx`) adds one "Add photos" button under Notes in the journal entry form and the send form, outside Add details. Picked photos become 64 px thumbnails at once from local previews and upload in the background, with a spinner each; a failure gets one silent retry when it looks like a dropped connection, then a retry button on its thumbnail. Pressing Save while photos are still uploading waits for them, and the button reads "Saving… (1 photo left)"; a photo that failed blocks the save with "1 photo didn't upload. Retry it or remove it." If a form was left open so long that its uploads were swept, the save is refused, the form uploads its new photos again and asks for another Save. Removing a saved photo takes effect when the edit is saved. Save and add another doesn't carry photos to the next climb, and an undated send disables the button with "Add a date to add photos". There is no reordering.

`JournalPhotos` draws one photo at the row's width up to `max-w-md`, at its own shape with portraits taller than 4:5 cropped on screen, or two to four in a scroll-snap strip with the next photo peeking in and a "1 / N" counter. Images load lazily with their stored size reserved. Pressing one opens it whole in a lightbox that pages with buttons, arrow keys or a swipe.

## Tests

`backend/db/tests/features/journal_photos.rs` covers the limits, attaching and detaching inside the save batch, cascades and the delete queue, and visibility in journal reads, the feed and both send lists. `tests/worker/journal-photos.ts` covers WebP and JPEG uploads, the stored object and its presigned URL, the refund after a failed re-encode, refusing someone else's photo, who receives URLs on the journal and both send lists, entry deletion removing the object and the daily cron. `journal-photo-picker.dom.test.tsx` covers the picker inside the form, and `backend/domain/src/journal_photos.rs` checks the presigned URL against one generated by `aws s3 presign`.
