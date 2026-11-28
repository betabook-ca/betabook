import { afterEach, expect, it, vi } from "vitest";

import { reloadStaleRoute } from "./reload-stale-route";

const runningBuild = "e957bc90-d259-40cb-b233-9c7a3526bc0e";
const liveBuild = "0748ad52-1014-4caf-b7de-cbeff8a5b41d";

function setup(response: Response) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
  const storage = new Map<string, string>();
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  return { fetch, reload: vi.fn<() => void>() };
}

afterEach(() => vi.unstubAllGlobals());

it("reloads at most once per live build even when two routes fail concurrently", async () => {
  const { fetch, reload } = setup(new Response(liveBuild));
  fetch.mockImplementation(async () => new Response(liveBuild));

  expect(
    await Promise.all([
      reloadStaleRoute(runningBuild, reload),
      reloadStaleRoute(runningBuild, reload),
    ]),
  ).toEqual([true, false]);
  expect(await reloadStaleRoute(runningBuild, reload)).toBe(false);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    "/build-id.txt",
    expect.objectContaining({ cache: "no-store" }),
  );
});

it.each([
  ["current build", runningBuild, 200],
  ["HTML fallback", "<html></html>", 200],
  ["missing build marker", liveBuild, 404],
])("keeps the retry screen for %s", async (_scenario, body, status) => {
  const { reload } = setup(new Response(body, { status }));
  expect(await reloadStaleRoute(runningBuild, reload)).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});

it("keeps the retry screen when the build check fails", async () => {
  const { fetch, reload } = setup(new Response(liveBuild));
  fetch.mockRejectedValue(new TypeError("Offline"));
  expect(await reloadStaleRoute(runningBuild, reload)).toBe(false);
  expect(reload).not.toHaveBeenCalled();
});
