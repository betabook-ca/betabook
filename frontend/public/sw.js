self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const readMessage = (data) => {
  try {
    return data?.json() ?? {};
  } catch {
    return {};
  }
};

const notificationPath = (candidate) => {
  if (
    typeof candidate === "string" &&
    /^\/(?![/\\])/.test(candidate) &&
    !/\p{Cc}/u.test(candidate)
  ) {
    const resolved = new URL(candidate, self.location.origin);
    if (resolved.origin === self.location.origin) return candidate;
  }
  return "/feed";
};

self.addEventListener("push", (event) => {
  const message = readMessage(event.data);
  event.waitUntil(
    self.registration.showNotification(message.title || "Betabook", {
      body: message.body || "",
      icon: "/branding/app-icon-192.png",
      tag: message.tag || "send-alert",
      renotify: false,
      silent: message.silent === true,
      data: { url: notificationPath(message.url) },
    }),
  );
});

const openAlert = async (href) => {
  const windows = await self.clients.matchAll({ type: "window" });
  const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
  if (open) {
    try {
      const navigated = await open.navigate(href);
      if (navigated?.url === href) {
        await navigated.focus();
        return;
      }
    } catch {
      // navigate() rejects for a window this worker no longer controls.
    }
  }
  try {
    const launched = await self.clients.openWindow(href);
    if (launched && launched.url !== href) {
      // A standalone app can launch at its start URL instead of the alert URL.
      await launched.navigate(href);
    }
  } catch {
    // The browser may decline to open a window, or the new window may have closed.
  }
};

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = notificationPath(event.notification.data?.url);
  event.waitUntil(openAlert(new URL(path, self.location.origin).href));
});
