const BUILD_ID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export async function reloadStaleRoute(
  runningBuild: string | undefined,
  reload: () => void,
): Promise<boolean> {
  if (!runningBuild) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch("/build-id.txt", { cache: "no-store", signal: controller.signal });
    if (!response.ok) return false;
    const liveBuild = (await response.text()).trim();
    if (!BUILD_ID_PATTERN.test(liveBuild) || liveBuild === runningBuild) return false;

    // Mark the attempt before reloading. Session storage survives a reload and
    // also guards against concurrent failures or HTML from the previous build.
    const key = `betabook:route-reload:${liveBuild}`;
    if (sessionStorage.getItem(key)) return false;
    sessionStorage.setItem(key, "1");
    reload();
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
