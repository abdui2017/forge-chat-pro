self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  if (data.type !== "incoming-call") return;

  const media = data.mediaType === "video" ? "video call" : "voice call";
  const caller = typeof data.callerName === "string" && data.callerName.trim() ? data.callerName.trim() : "A Forge friend";
  event.waitUntil(self.registration.showNotification("Forge · incoming call", {
    body: `${caller} is calling you (${media}). Tap to open Forge and answer.`,
    icon: "/forge-mark.svg",
    badge: "/forge-mark.svg",
    tag: `forge-call-${String(data.callId || "incoming")}`,
    renotify: true,
    requireInteraction: true,
    vibrate: [220, 100, 220, 100, 420],
    data: { url: "/", callId: data.callId || null },
    actions: [{ action: "open", title: "Open Forge" }],
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL("/", self.location.origin).href;
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const app = clients.find((client) => new URL(client.url).origin === self.location.origin);
    if (app) {
      await app.navigate(target);
      await app.focus();
      return;
    }
    await self.clients.openWindow(target);
  })());
});
