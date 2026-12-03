import assert from "node:assert/strict";

import { required, type SmokeContext } from "./harness.ts";
import { apiJson, postAction } from "./validate-api.ts";

/** The year the recap shows today, in UTC as the test Worker sees it. */
function recapYear(now = new Date()) {
  return now.getUTCMonth() < 2 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
}

export async function testYearReview({ server, db, signIn }: SmokeContext) {
  const owner = await signIn("year-owner");
  const stranger = await signIn("year-stranger");
  const year = recapYear();
  await db.prepare("UPDATE user SET is_private=0, name='Year Owner' WHERE id='year-owner'").run();
  const area = required(
    await db
      .prepare("INSERT INTO areas(name) VALUES ('Year area') RETURNING id")
      .first<{ id: number }>(),
  );
  const climb = required(
    await db
      .prepare(
        "INSERT INTO climbs(area_id,name,type,grade) VALUES (?, 'Year climb', 'boulder', 5) RETURNING id",
      )
      .bind(area.id)
      .first<{ id: number }>(),
  );
  await db
    .prepare(
      "INSERT INTO sends(user_id,climb_id,ascent_style,suggested_grade,date_sent,comment) VALUES ('year-owner',?,'flash',5,?,'Year sentinel')",
    )
    .bind(climb.id, `${year}-05-01`)
    .run();

  // Only the owner reads their own recap rows.
  const page = "/api/pages/users/year-owner/year";
  assert.equal((await server.fetch(page)).status, 401);
  assert.equal((await server.fetch(page, { headers: { cookie: stranger } })).status, 404);
  const own = await apiJson(
    server.fetch(page, { headers: { cookie: owner } }),
    "/api/pages/users/{id}/year",
  );
  assert.equal(own.year, year);
  assert.equal(own.share, null);
  assert.deepEqual(
    own.data.sends.map((send) => send.comment),
    ["Year sentinel"],
  );
  const html = await server.fetch("/users/year-owner/year", { headers: { cookie: owner } });
  assert.equal(html.status, 200);
  assert.match(await html.text(), new RegExp(`Your ${year} in climbing`));
  await apiJson(
    server.fetch("/api/year-review/status", { headers: { cookie: owner } }),
    "/api/year-review/status",
  );

  // A link shares only the recap year, and reads the same rows signed out.
  const wrong = await postAction(server, owner, "shareYearReview", year - 1, "never");
  assert.equal(wrong.ok, false);
  const share = await postAction(server, owner, "shareYearReview", year, "7d");
  assert.equal(share.ok, true, JSON.stringify(share));
  const token = share.value.token;
  const link = "/api/pages/year/" + token;
  const shared = await apiJson(server.fetch(link), "/api/pages/year/{token}");
  assert.ok("owner" in shared);
  assert.equal(shared.owner.name, "Year Owner");
  assert.deepEqual(
    shared.data.sends.map((send) => send.comment),
    ["Year sentinel"],
  );
  const preview = await server.fetch("/year/" + token);
  assert.equal(preview.status, 200);
  const head = await preview.text();
  assert.match(head, /Year Owner&#39;s \d{4} climbing year in review/);
  assert.match(head, /og\/year-in-review\.png/);
  assert.deepEqual(
    await apiJson(server.fetch(link, { headers: { cookie: owner } }), "/api/pages/year/{token}"),
    { redirectTo: `/users/year-owner/year/${year}` },
  );
  const redirect = await server.fetch("/year/" + token, {
    headers: { cookie: owner },
    redirect: "manual",
  });
  assert.equal(redirect.status, 307);

  // A link shares what its owner sees: going private keeps it working, and a
  // private profile can still share.
  await db.prepare("UPDATE user SET is_private=1 WHERE id='year-owner'").run();
  assert.equal((await server.fetch(link)).status, 200);
  assert.equal((await server.fetch("/year/" + token)).status, 200);
  const renewed = await postAction(server, owner, "shareYearReview", year, "7d");
  assert.equal(renewed.ok, true, JSON.stringify(renewed));
  assert.equal(renewed.value.token, token);
  await db.prepare("UPDATE user SET is_private=0 WHERE id='year-owner'").run();
}
