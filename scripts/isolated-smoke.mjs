const base = process.env.MANUS_WEBDEV_TEST_BASE_URL;
if (!base) throw new Error("MANUS_WEBDEV_TEST_BASE_URL is required.");
const password = "forgechat-test-passphrase-2026";
const origin = base;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function cookieFrom(response) {
  const cookies = response.headers.getSetCookie?.() ?? [];
  return cookies.map((value) => value.split(";", 1)[0]).filter(Boolean).join("; ");
}
async function signup(username, name) {
  const response = await fetch(`${base}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ name, username, email: `${username}@forgechat.test`, password }),
  });
  const body = await response.json();
  assert(response.ok, `Signup for ${username} failed (${response.status}): ${JSON.stringify(body)}`);
  const cookie = cookieFrom(response);
  assert(cookie, `Signup for ${username} did not set a session cookie.`);
  return { cookie, user: body.user };
}
async function call(cookie, path, input, mutation = false) {
  const url = new URL(`/api/trpc/${path}`, base);
  url.searchParams.set("batch", "1");
  url.searchParams.set("input", JSON.stringify({ 0: { json: input ?? null } }));
  const response = await fetch(url, {
    method: mutation ? "POST" : "GET",
    headers: { cookie, origin, ...(mutation ? { "content-type": "application/json" } : {}) },
    ...(mutation ? { body: JSON.stringify({ 0: { json: input ?? null } }) } : {}),
  });
  const data = await response.json();
  const entry = Array.isArray(data) ? data[0] : data;
  if (entry?.error) {
    const error = new Error(entry.error.json?.message ?? entry.error.message ?? `tRPC ${path} failed`);
    error.code = entry.error.json?.data?.code;
    throw error;
  }
  assert(response.ok, `tRPC ${path} returned ${response.status}.`);
  return entry?.result?.data?.json ?? entry?.result?.data;
}
async function expectForbidden(cookie, path, input, mutation = false) {
  let failed = false;
  try { await call(cookie, path, input, mutation); }
  catch (error) { failed = error.code === "FORBIDDEN"; }
  assert(failed, `${path} should have been forbidden.`);
}

const admin = await signup("firstadmin", "First App Admin");
const adminSessionResponse = await fetch(`${base}/api/auth/get-session`, { headers: { cookie: admin.cookie, origin } });
const adminSession = await adminSessionResponse.json();
assert(adminSession?.user?.role === "admin", "The first account should claim the app admin role.");
const server = await call(admin.cookie, "community.spaces.create", { name: "Shared test space", description: "isolated integration test", joinMode: "everyone", inviteUserIds: [] }, true);
assert(server?.id, "The admin should be able to create a server.");
await call(admin.cookie, "community.spaces.send", { spaceId: server.id, channel: "general", body: "A real stored message." }, true);

const member = await signup("frienduser", "Friend Account");
const memberSessionResponse = await fetch(`${base}/api/auth/get-session`, { headers: { cookie: member.cookie, origin } });
const memberSession = await memberSessionResponse.json();
assert(memberSession?.user?.role === "member", "Subsequent accounts should be members, not admins.");
const memberSpaces = await call(member.cookie, "community.spaces.list");
assert(memberSpaces.some((space) => space.id === server.id), "New accounts should join everyone-mode servers.");
await call(member.cookie, "community.spaces.send", { spaceId: server.id, channel: "general", body: "Member message with timestamp." }, true);
await expectForbidden(member.cookie, "community.spaces.audit", { spaceId: server.id, limit: 100 });
await expectForbidden(member.cookie, "community.spaces.create", { name: "Nope", joinMode: "everyone", inviteUserIds: [] }, true);

const history = await call(admin.cookie, "community.spaces.audit", { spaceId: server.id, limit: 100 });
assert(history.length >= 2 && history.some((message) => message.username === "frienduser" && message.createdAt), "Moderation history should include real author and timestamp data.");
await call(member.cookie, "community.friends.request", { username: "firstadmin" }, true);
const pending = await call(admin.cookie, "community.friends.pending");
assert(pending.incoming.length === 1, "Incoming friend request should be visible to its recipient.");
await call(admin.cookie, "community.friends.respond", { id: pending.incoming[0].id, accept: true }, true);
const opened = await call(member.cookie, "community.dms.open", { userId: admin.user.id }, true);
await call(member.cookie, "community.dms.send", { threadId: opened.id, body: "Private friend message." }, true);
const dmMessages = await call(admin.cookie, "community.dms.messages", { threadId: opened.id });
assert(dmMessages.some((message) => message.body === "Private friend message."), "Accepted friends should have a shared private conversation.");
await call(admin.cookie, "community.spaces.ban", { spaceId: server.id, userId: member.user.id, banned: true }, true);
await expectForbidden(member.cookie, "community.spaces.send", { spaceId: server.id, channel: "general", body: "This must be blocked." }, true);
await call(admin.cookie, "community.spaces.ban", { spaceId: server.id, userId: member.user.id, banned: false }, true);
console.log("PASS: account signup/sign-in session, first-admin claim, all-accounts server membership, role checks, database messages/timestamps, friends, DMs, moderation audit, and ban enforcement.");
