import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { required } from "./harness.ts";
import type { SmokeContext } from "./harness.ts";
import { apiJson, postAction } from "./validate-api.ts";

const isoDay = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

export async function testSendAlerts({ server, db, signIn }: SmokeContext) {
  const climber = await signIn("alerts-climber");
  const friend = await signIn("alerts-friend");
  await db.prepare("UPDATE user SET is_private=0 WHERE id='alerts-climber'").run();
  await db
    .prepare(
      "INSERT INTO friendships(user_id,friend_id,status,requested_by) VALUES('alerts-climber','alerts-friend','accepted','alerts-friend')",
    )
    .run();
  const area = required(
    await db
      .prepare("INSERT INTO areas(name) VALUES ('Alerts crag') RETURNING id")
      .first<number>("id"),
  );
  const climb = async (name: string) =>
    required(
      await db
        .prepare("INSERT INTO climbs(area_id,name,type,grade) VALUES(?,?,'boulder',4) RETURNING id")
        .bind(area, name)
        .first<number>("id"),
    );
  const today = isoDay(0);
  const send = (climbId: number, entryDate: string) =>
    postAction(server, climber, "createJournalEntry", {
      __formData: [
        ["kind", "session"],
        ["climbId", String(climbId)],
        ["sent", "on"],
        ["suggestedGrade", "4"],
        ["ascentStyle", "redpoint"],
        ["entryDate", entryDate],
      ],
    });

  async function waitForUnread(expected: number) {
    const deadline = Date.now() + 10_000;
    let unread;
    do {
      unread = await db
        .prepare(
          "SELECT count(*) AS n FROM send_alerts WHERE recipient_id='alerts-friend' AND read_at IS NULL",
        )
        .first<number>("n");
      if (unread === expected) return;
      await delay(50);
    } while (Date.now() < deadline);
    assert.equal(unread, expected, "a new send should alert the friend");
  }
  const unreadCount = async (cookie = friend) => {
    const response = await server.fetch("/api/notifications?view=count", { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /private, no-store/);
    return (await apiJson(response, "/api/notifications")).count;
  };

  const imported = await postAction(
    server,
    climber,
    "importSends",
    [
      {
        climbId: await climb("Imported problem"),
        ascentStyle: "flash",
        dateSent: isoDay(-1),
        comment: null,
        gradeFeel: "solid",
        gradeText: null,
        rating: null,
      },
    ],
    { gradeScale: "native", onConflict: "skip", batchId: "alerts-import" },
  );
  assert.equal(imported.ok && imported.value.imported, 1);
  assert.deepEqual(await send(await climb("Old problem"), isoDay(-30)), { ok: true });
  assert.deepEqual(await send(await climb("Fresh problem"), today), { ok: true });
  await waitForUnread(1);
  assert.equal(await unreadCount(), 1);
  assert.deepEqual(
    (
      await db
        .prepare("SELECT day FROM send_alerts WHERE recipient_id='alerts-friend'")
        .all<{ day: string }>()
    ).results.map((row) => row.day),
    [today],
    "imports and back-dated sends alert no one",
  );
  assert.equal(await unreadCount(climber), 0);

  assert.deepEqual(await postAction(server, friend, "markNotificationsRead"), { ok: true });
  assert.equal(await unreadCount(), 0);
  assert.deepEqual(await send(await climb("Second problem"), today), { ok: true });
  await waitForUnread(1);

  assert.deepEqual(await send(await climb("Earlier ascent"), isoDay(-2)), { ok: true });
  await waitForUnread(2);
  const sendId = required(
    await db
      .prepare(
        "SELECT id FROM sends WHERE user_id='alerts-climber' AND date_sent=? ORDER BY id DESC LIMIT 1",
      )
      .bind(today)
      .first<number>("id"),
  );
  const feed = await apiJson(
    await server.fetch(`/api/pages/feed?send=${sendId}`, { headers: { cookie: friend } }),
    "/api/pages/feed",
  );
  const activities = feed.page.days.flatMap((day) => day.activities);
  assert.ok(activities.some((a) => a.kind === "send" && a.id === sendId));
  assert.ok(
    activities.some((a) => a.climbName === "Old problem"),
    "the normal Feed still includes sends outside the batch",
  );

  const notifications = async () =>
    (
      await apiJson(
        await server.fetch("/api/pages/account", { headers: { cookie: friend } }),
        "/api/pages/account",
      )
    ).notifications;
  assert.deepEqual(
    await notifications(),
    {
      friendRequestEmails: true,
      companionTagEmails: true,
      changeRequestEmails: true,
      friendRequestPush: false,
      friendSendPush: false,
    },
    "push starts off until a device turns it on",
  );
  assert.deepEqual(
    await postAction(server, friend, "setNotificationPreferences", {
      friendRequestEmails: false,
      friendRequestPush: true,
      friendSendPush: true,
    }),
    { ok: false, error: "Reload the page and try again." },
  );
  assert.deepEqual(await notifications(), {
    friendRequestEmails: true,
    companionTagEmails: true,
    changeRequestEmails: true,
    friendRequestPush: false,
    friendSendPush: false,
  });
  assert.deepEqual(
    await postAction(server, friend, "setNotificationPreferences", { friendRequestEmails: false }),
    { ok: true },
  );
  assert.equal(await unreadCount(), 2, "the badge counts both climb dates");
  assert.deepEqual(await notifications(), {
    friendRequestEmails: false,
    companionTagEmails: true,
    changeRequestEmails: true,
    friendRequestPush: false,
    friendSendPush: false,
  });
  assert.equal(
    (
      await postAction(server, friend, "setNotificationPreferences", {
        friendRequestEmails: false,
        friendRequestPush: false,
      })
    ).ok,
    false,
  );
  const account = await apiJson(
    await server.fetch("/api/pages/account", { headers: { cookie: friend } }),
    "/api/pages/account",
  );

  assert.equal(
    account.pushPublicKey,
    "BH9MkD1BON_nyRcBzc8TTk9f-vpJdMVfsPt4_mKG3ot-WTrXOyYasmMIe5S3gJlBpp0xXfJAJ6-uL75g1OuHxfI",
  );
  // Registered last, after every send above, so no test posts to a real push service.
  const keys = {
    p256dh:
      "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
    auth: "BTBZMqHH6r4Tts7J_aSIgg",
  };
  const endpoint = "https://fcm.googleapis.com/fcm/send/alerts-friend-device";
  const devices = () =>
    db
      .prepare("SELECT user_id FROM push_subscriptions WHERE endpoint=?")
      .bind(endpoint)
      .all<{ user_id: string }>()
      .then((r) => r.results.map((row) => row.user_id));
  for (const bad of [
    { endpoint: "https://169.254.169.254/latest", ...keys },
    { endpoint, p256dh: keys.auth, auth: keys.auth },
  ]) {
    assert.deepEqual(await postAction(server, friend, "savePushSubscription", bad), {
      ok: false,
      error: "This browser's notifications aren't supported.",
    });
  }
  assert.deepEqual(await devices(), []);
  assert.deepEqual(
    await postAction(server, friend, "savePushSubscription", { endpoint, ...keys }),
    { ok: true, value: { friendRequestPush: false, friendSendPush: false } },
  );
  const pushChoices = { friendRequestPush: true, friendSendPush: false };
  assert.equal(
    (await postAction(server, climber, "setNotificationPreferences", { endpoint, ...pushChoices }))
      .ok,
    false,
  );
  assert.deepEqual(
    await postAction(server, friend, "setNotificationPreferences", { endpoint, ...pushChoices }),
    { ok: true },
  );
  assert.deepEqual(
    await postAction(server, friend, "savePushSubscription", { endpoint, ...keys }),
    { ok: true, value: pushChoices },
  );
  assert.deepEqual(await devices(), ["alerts-friend"]);
  assert.deepEqual(await postAction(server, climber, "deletePushSubscription", endpoint), {
    ok: true,
  });
  assert.deepEqual(await devices(), ["alerts-friend"], "only the owner can unsubscribe");
  assert.deepEqual(await postAction(server, friend, "deletePushSubscription", endpoint), {
    ok: true,
  });
  assert.deepEqual(await devices(), []);
}
