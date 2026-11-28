import assert from "node:assert/strict";

import { required } from "./harness.ts";
import type { SmokeContext } from "./harness.ts";
import { apiJson, postAction } from "./validate-api.ts";

// 40 × 30 WebP, the shape the browser prepares before uploading.
const webp = Buffer.from(
  "UklGRv4BAABXRUJQVlA4IPIBAAAwCwCdASooAB4APtFYp00oJSOiKqoBABoJbACdMoR0XIEpr9MxU/oKZt89m/sn6u8Cr/Tf" +
    "ZA9ADyr/2V+E9v1eMA8xXOp9BB+gCunxTkKFXGqWHeum1RQ87fJn8NG5xeDDYAD+6WyZBVyXlwRxzLMq5JmiqfkKfRaCVS8D" +
    "7/jC4r/puZsZwnfO+R0Kq2SaKjdRr7hftFYdxrznxFtSgc0xesACCsKNXEzHhuGZ81D3V/qvWPc58x2EaOZLZ+Rgj3fMRJan" +
    "82pwoUByx8nGO3TLMDVD3oQp8sYYZ/Oi8mi/bHoTT0Nh8BFScUheNuk3WzeJTK2GrgL4NKyvcqqnpfP3t414f4/yvd+qLy1k" +
    "XESrxTppDysQSh49VeUFX/4mSkENi/foZyFRColGeMn10XrMvXC+Pi05fAj+l8Lz9ZMUQ2bn8ILJo3KfA2AMh67rbQmxuvji" +
    "r5G9kHAgIqXf+iUUZWtLgxr8rnNWeORwCBoctg6wAIK0iaF11YJFRJeD/D1A15ejRHz39P+cf8ndP+3/F//Zv9Q+f6L/7/+M" +
    "GQfC/PY/LNf3cINhPDRoZmvLFSLZdHBlXrGJ20mZf3PDRyZkgVQ107jj7cj5lX/0PPr1Bo2fI0eM7oT2mv9WIx53anCgAgk8" +
    "ModpPADnnd0Jp6JAAAA=",
  "base64",
);

// 40 × 30 JPEG, what Safari uploads since its canvas can't encode WebP.
const jpeg = Buffer.from(
  "/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYzLjEuMTAyAP/bAEMACBAQExATFhYWFhYWGhgaGxsbGhoaGhsbGx0dHSIi" +
    "Ih0dHRsbHR0gICIiJSYlIyMiIyYmKCgoMDAuLjg4OkVFU//EAIsAAQEBAQEBAAAAAAAAAAAAAAUABAcGAwEAAwEBAQEAAAAA" +
    "AAAAAAAABQAGBAcDAhAAAQMCBAUEAwEBAAAAAAAAAQISEQMABCEyEzFhUUGBFAVCMyKxwSNSEQABAgUABwUJAQEBAAAAAAAB" +
    "AhEAMQMSBCGBEzIiQlGxQWHBglIzFAWyojRxoVNi8P/AABEIAB4AKAMBEgACEgADEgD/2gAMAwEAAhEDEQA/AOXHfqVVIp5w" +
    "HfEAACSSpWQHMm16RCvV02vUrZUKcwVhBcoA9Y6Z9Lts3OXj1VC+1IZuEGYH/JMzHJCC9Fcgm91dLtA/sG1GoVlKfLp4xT5f" +
    "v64mTs2HVkiEKWL9yp1gAuFBL5bSKWxqdDY5zFpJUj02w3/TXsOLm7j2z1b21crzLx8ZSC6dEpr69HecZilW22nLK/RO212/" +
    "ccnx/l4o10202WH5nmk9VESi4QpAxxRtZf8Am59q7elLTOPKe7YvGVjSGIW5oUU/igCFNzBQIIMc7+2PJScElJTSWla1QoyK" +
    "blpKXEg8BmZzjiLtfkpGHtvh+C+y7ve25t92ZzA3BD/EE8SVbPwdnBl4wArJIICxL/3dBSsWFFI4VJvcTZ9P6MA4NeIJUmkc" +
    "4k6YATOZKsgB1JtjCKf61Cm1qi1oU1JgVWVCpbCAOIzEZxwF3eR8wqpAK6n2jw6JiOyAy8ZY4Eo2rmdtwAE9Jcx84K6lK/ZF" +
    "rrXkZP7Ue+MX2wPETZ4OzwtTxXuKIpBUQl/Ck1vFz4a3nMdrSSU+l2Gfnr2HFzN17Hf9M7auVlVZtzrK/t1SteIwpV8VtruD" +
    "/Rh7Fu7Oej+xH52AMvLqLqU76i7XNzOyAO5QEhFzWWg0TRZ16OByOa7elLTOOdYn7VeP0LsT9qvH6FlaW4NfbDS3Br7YI5/5" +
    "NT0/SIc/8mp6fpEaUahcjUL8zKEyjm9LfGvshpb419kZcX8PP8uxfw8/yy+Dz+nzhwef0+cEVQqjBT73U+9mV90K+6NdDm1e" +
    "cNDm1ecLo0i5GkXiM4TOAmT71WrsEOT71WrsEf/Z",
  "base64",
);

const BAD_SIGNATURE = "0".repeat(64);

export async function testJournalPhotos({
  server,
  db,
  signIn,
  bucket,
  scheduled,
}: SmokeContext & {
  bucket: R2Bucket;
  scheduled: (cron: string) => Promise<string>;
}) {
  const owner = await signIn("photo-owner");
  const friend = await signIn("photo-friend");
  const stranger = await signIn("photo-stranger");
  await db
    .prepare(
      "UPDATE user SET is_private = 0, journal_visibility = 'friends' WHERE id IN ('photo-owner','photo-friend','photo-stranger')",
    )
    .run();
  await db
    .prepare(
      "INSERT INTO friendships(user_id,friend_id,status,requested_by) VALUES ('photo-friend','photo-owner','accepted','photo-owner')",
    )
    .run();

  async function upload(cookie: string, bytes = webp, type = "image/webp") {
    const form = new FormData();
    form.append("photo", new Blob([bytes], { type }), "photo.webp");
    const multipart = new Response(form);
    const response = await server.fetch("/api/actions/uploadJournalPhoto", {
      method: "POST",
      headers: { cookie, "content-type": required(multipart.headers.get("content-type")) },
      body: await multipart.arrayBuffer(),
    });
    assert.equal(response.status, 200);
    return apiJson(response, "/api/actions/uploadJournalPhoto");
  }

  const refusedType = await upload(owner, Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg");
  assert.equal(refusedType.ok, false);

  const first = await upload(owner);
  assert.ok(first.ok);
  assert.equal(first.value.width, 40);
  assert.equal(first.value.height, 30);
  assert.match(
    first.value.url,
    /^\/api\/journal-photos\/photo-owner\/[a-f0-9]{32}\.webp\?expires=\d+&signature=[a-f0-9]{64}$/,
  );

  const photo = await server.fetch(first.value.url);
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("content-type"), "image/webp");
  assert.match(photo.headers.get("cache-control") ?? "", /^private, .*immutable/);
  const stored = Buffer.from(await photo.arrayBuffer());
  assert.equal(stored.toString("ascii", 8, 12), "WEBP");
  const fromSafari = await upload(owner, jpeg, "image/jpeg");
  assert.ok(fromSafari.ok);
  assert.deepEqual([fromSafari.value.width, fromSafari.value.height], [40, 30]);
  const converted = await server.fetch(fromSafari.value.url);
  assert.equal(converted.headers.get("content-type"), "image/webp");
  assert.equal(Buffer.from(await converted.arrayBuffer()).toString("ascii", 8, 12), "WEBP");

  // A header that parses on an image that doesn't decode.
  const uploadsUsed = () =>
    db
      .prepare("SELECT count FROM journal_photo_uploads WHERE user_id = 'photo-owner'")
      .first<number>("count");
  const usedBefore = await uploadsUsed();
  const undecodable = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x1e, 0x00, 0x28]),
    Buffer.alloc(64),
  ]);
  const broken = await upload(owner, undecodable, "image/jpeg");
  assert.equal(broken.ok, false);
  assert.equal(await uploadsUsed(), usedBefore);

  const tampered = first.value.url.replace(/signature=[a-f0-9]+/, `signature=${BAD_SIGNATURE}`);
  assert.equal((await server.fetch(tampered)).status, 404);

  await db.prepare("UPDATE user SET email_verified = 0 WHERE id = 'photo-stranger'").run();
  const unverified = await upload(stranger);
  assert.deepEqual(unverified, { ok: false, error: "Verify your email address to add photos." });
  await db.prepare("UPDATE user SET email_verified = 1 WHERE id = 'photo-stranger'").run();

  const entry = (photos: number[]) => ({
    __formData: [
      ["kind", "training"],
      ["entryDate", "2025-02-03"],
      ["body", "Fingerboard"],
      ["photosChanged", "true"],
      ...photos.map((id) => ["photo", String(id)]),
    ] as [string, string][],
  });
  const stolen = await postAction(server, stranger, "createJournalEntry", entry([first.value.id]));
  assert.deepEqual(stolen, {
    ok: false,
    error: "A photo is no longer available. Add it again, then save.",
  });
  assert.deepEqual(await postAction(server, owner, "createJournalEntry", entry([first.value.id])), {
    ok: true,
  });

  const journal = (cookie: string) =>
    server.fetch("/api/users/photo-owner/journal", { headers: { cookie } });
  const own = await apiJson(await journal(owner), "/api/users/{id}/journal");
  const [saved] = own.entries;
  assert.equal(saved.photos.length, 1);
  assert.equal(saved.photos[0].id, first.value.id);
  assert.equal((await server.fetch(saved.photos[0].url)).status, 200);

  const asFriend = await apiJson(await journal(friend), "/api/users/{id}/journal");
  assert.equal(asFriend.entries[0].photos.length, 1, "a friend reads the photo with the entry");
  const asStranger = await journal(stranger);
  const strangerBody = await asStranger.text();
  assert.doesNotMatch(strangerBody, /journal-photos/, "no URL reaches a reader without access");

  const key = required(first.value.url.match(/journal-photos\/([^?]+)/))[1];
  assert.ok(await bucket.head(key));
  assert.deepEqual(await postAction(server, owner, "deleteJournalEntry", saved.id), { ok: true });
  assert.equal(await bucket.head(key), null, "deleting the entry removes its photo object");
  const queued = await db
    .prepare("SELECT count(*) AS n FROM r2_pending_deletes WHERE object_key = ?")
    .bind(key)
    .first<number>("n");
  assert.equal(queued, 0);

  const stray = await upload(owner);
  assert.ok(stray.ok);
  const strayKey = required(stray.value.url.match(/journal-photos\/([^?]+)/))[1];
  await db
    .prepare("UPDATE journal_photos SET created_at = 0 WHERE id = ?")
    .bind(stray.value.id)
    .run();
  assert.equal(await scheduled("0 7 * * *"), "ok");
  assert.equal(await bucket.head(strayKey), null);
  const remaining = await db
    .prepare("SELECT count(*) AS n FROM journal_photos WHERE id = ?")
    .bind(stray.value.id)
    .first<number>("n");
  assert.equal(remaining, 0);
}
