import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { required } from "./harness.ts";
import type { SmokeContext } from "./harness.ts";
import { postAction } from "./validate-api.ts";

export interface SentEmail {
  to: string[];
  subject: string;
  text: string;
  html: string;
}

export async function testNotificationEmails({
  server,
  db,
  signIn,
  sentEmails,
  runDailyEmails,
}: SmokeContext & {
  sentEmails: () => Promise<SentEmail[]>;
  runDailyEmails: () => Promise<string>;
}) {
  const sentTo = async (id: string) =>
    (await sentEmails()).filter((email) => email.to[0] === `${id}@example.test`);
  async function waitForEmail(id: string) {
    const deadline = Date.now() + 10_000;
    do {
      const [email] = await sentTo(id);
      if (email) return email;
      await delay(50);
    } while (Date.now() < deadline);
    throw new Error("No email arrived for " + id);
  }

  // Password resets and deletions are confirmed right away.
  const resetToken = "emails-reset-token";
  await signIn("emails-reset");
  await db
    .prepare(
      "INSERT INTO verification (id,identifier,value,expires_at,created_at,updated_at) VALUES ('emails-reset',?,'emails-reset',?,1,1)",
    )
    .bind("reset-password:" + resetToken, Date.now() + 3_600_000)
    .run();
  const reset = (token: string) =>
    server.fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify({ token, newPassword: "new-passphrase" }),
    });
  assert.equal((await reset("wrong-token")).status, 400);
  assert.equal((await reset(resetToken)).status, 200);
  const changed = await waitForEmail("emails-reset");
  assert.equal(changed.subject, "Your Betabook password was changed");
  assert.match(changed.text, /http:\/\/localhost\/forgot-password/);
  assert.ok(!changed.text.includes(resetToken));
  assert.equal((await sentTo("emails-reset")).length, 1);

  const leaving = await signIn("emails-leaving");
  const deleted = await server.fetch("/api/auth/delete-user", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost", cookie: leaving },
    body: "{}",
  });
  assert.equal(deleted.status, 200);
  assert.equal((await waitForEmail("emails-leaving")).subject, "Your Betabook account was deleted");

  // Tags and change requests wait for the daily run.
  const author = await signIn("emails-author");
  const friend = await signIn("emails-friend");
  await signIn("bounce-friend");
  await signIn("emails-admin");
  await db.batch([
    db.prepare("UPDATE user SET is_private=0 WHERE id='emails-author'"),
    db.prepare("UPDATE user SET role='admin' WHERE id='emails-admin'"),
    db.prepare(
      "INSERT INTO friendships(user_id,friend_id,status,requested_by) VALUES('emails-author','emails-friend','accepted','emails-author'),('bounce-friend','emails-author','accepted','emails-author')",
    ),
  ]);
  const area = required(
    await db
      .prepare("INSERT INTO areas(name) VALUES('Emails crag') RETURNING id")
      .first<number>("id"),
  );
  await db
    .prepare("INSERT INTO admin_area_scopes(user_id,area_id) VALUES('emails-admin',?)")
    .bind(area)
    .run();
  assert.equal((await postAction(server, author, "requestAreaDelete", area)).ok, true);
  const day = new Date().toISOString().slice(0, 10);
  const tag = (...friends: string[]) =>
    postAction(server, author, "createJournalEntry", {
      __formData: [
        ["kind", "training"],
        ["entryDate", day],
        ["body", "Private beta"],
        ...friends.map((id): [string, string] => ["companion", id]),
      ],
    });
  assert.deepEqual(await tag("emails-friend", "bounce-friend"), { ok: true });
  assert.equal((await sentTo("emails-friend")).length, 0);

  assert.notEqual(await runDailyEmails(), "ok", "a rejected email fails the run");
  const [tagged] = await sentTo("emails-friend");
  assert.equal(tagged.subject, "emails-author tagged you on Betabook");
  assert.ok(tagged.text.includes(`http://localhost/users/emails-author/journal?date=${day}`));
  assert.ok(tagged.text.includes("http://localhost/account#notifications"));
  assert.ok(!tagged.html.includes("Private beta"));
  const [review] = await sentTo("emails-admin");
  assert.equal(review.subject, "1 change request to review");
  assert.ok(review.text.includes("http://localhost/admin/requests"));
  assert.deepEqual(
    (
      await db
        .prepare("SELECT user_id FROM journal_companions WHERE emailed_at IS NULL")
        .all<{ user_id: string }>()
    ).results.map((row) => row.user_id),
    ["bounce-friend"],
    "only the rejected email is retried",
  );

  await db.prepare("UPDATE user SET email='retried@example.test' WHERE id='bounce-friend'").run();
  assert.deepEqual(
    await postAction(server, friend, "setNotificationPreferences", { companionTagEmails: false }),
    { ok: true },
  );
  assert.deepEqual(await tag("emails-friend"), { ok: true });
  assert.equal(await runDailyEmails(), "ok");
  assert.equal((await sentTo("retried")).length, 1);
  assert.equal((await sentTo("emails-friend")).length, 1, "muted tags are not emailed");
}
