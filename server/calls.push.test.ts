import { TRPCError } from "@trpc/server";
import { and, eq, inArray } from "drizzle-orm";
import { nanoid } from "nanoid";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authUsers, callSignals, callSessions, friendLinks, pushKeyring, pushSubscriptions } from "../drizzle/schema";
import { appRouter } from "./routers";
import { getDb } from "./db";
import type { AppUser, TrpcContext } from "./_core/context";

const testIds: string[] = [];
let callerUser: AppUser;
let friendUser: AppUser;
let outsiderUser: AppUser;

async function database() {
  const db = await getDb();
  if (!db) throw new Error("Integration test requires the isolated database provided by manus-webdev-test.");
  return db;
}

function appContext(user: AppUser): TrpcContext {
  return { user, req: {} as TrpcContext["req"], res: {} as TrpcContext["res"] };
}

async function createUser(label: string): Promise<AppUser> {
  const db = await database();
  const suffix = nanoid(12).toLowerCase();
  const user: AppUser = {
    id: `test-${label}-${suffix}`,
    name: `Test ${label}`,
    username: `${label}-${suffix}`.slice(0, 32),
    email: `${label}-${suffix}@example.invalid`,
    role: "member",
  };
  await db.insert(authUsers).values({ ...user, emailVerified: false });
  testIds.push(user.id);
  return user;
}

beforeEach(async () => {
  testIds.length = 0;
  callerUser = await createUser("caller");
  friendUser = await createUser("friend");
  outsiderUser = await createUser("outsider");
  const db = await database();
  await db.insert(friendLinks).values({ id: nanoid(), requesterId: callerUser.id, targetId: friendUser.id, status: "accepted" });
});

afterEach(async () => {
  if (!testIds.length) return;
  const db = await database();
  await db.delete(authUsers).where(inArray(authUsers.id, testIds));
  testIds.length = 0;
});

describe("community.calls", () => {
  it("restricts calls to accepted friends and exchanges offer, ICE, and answer signals", async () => {
    const caller = appRouter.createCaller(appContext(callerUser));
    const friend = appRouter.createCaller(appContext(friendUser));
    const outsider = appRouter.createCaller(appContext(outsiderUser));
    const offer = JSON.stringify({ type: "offer", sdp: "offer-sdp" });
    const answer = JSON.stringify({ type: "answer", sdp: "answer-sdp" });
    const ice = JSON.stringify({ candidate: "candidate:1 1 UDP 1 192.0.2.1 5000 typ host", sdpMid: "0", sdpMLineIndex: 0 });

    await expect(caller.community.calls.start({ calleeId: outsiderUser.id, mediaType: "video", offer }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });

    const { id } = await caller.community.calls.start({ calleeId: friendUser.id, mediaType: "video", offer });
    expect((await caller.community.calls.active()).find((call) => call.id === id)?.direction).toBe("outgoing");
    expect((await friend.community.calls.active()).find((call) => call.id === id)?.direction).toBe("incoming");

    await expect(outsider.community.calls.events({ callId: id, afterId: 0 }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await friend.community.calls.events({ callId: id, afterId: 0 })).signals)
      .toEqual(expect.arrayContaining([expect.objectContaining({ kind: "offer", payload: offer })]));

    await caller.community.calls.candidate({ callId: id, candidate: ice });
    await expect(outsider.community.calls.candidate({ callId: id, candidate: ice }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await friend.community.calls.respond({ callId: id, accept: true, answer });

    const callerEvents = await caller.community.calls.events({ callId: id, afterId: 0 });
    expect(callerEvents.status).toBe("accepted");
    expect(callerEvents.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "candidate", senderId: callerUser.id, payload: ice }),
      expect.objectContaining({ kind: "answer", senderId: friendUser.id, payload: answer }),
    ]));

    await friend.community.calls.end({ callId: id });
    expect(await caller.community.calls.active()).toEqual([]);
  });
});

describe("community.push", () => {
  const endpoint = "https://fcm.googleapis.com/fcm/send/forge-isolated-test-subscription";
  const keys = { p256dh: "B".repeat(65), auth: "A".repeat(32) };

  it("initializes an encrypted VAPID keypair and saves/removes only the signed-in device subscription", async () => {
    const db = await database();
    const caller = appRouter.createCaller(appContext(callerUser));
    const outsider = appRouter.createCaller(appContext(outsiderUser));

    const { publicKey } = await caller.community.push.publicKey();
    expect(publicKey).toMatch(/^[A-Za-z0-9_-]+$/);
    const [keyRow] = await db.select().from(pushKeyring).where(eq(pushKeyring.id, 1)).limit(1);
    expect(keyRow?.encryptedPrivateKey).toMatch(/^v1\.[^.]+\.[^.]+\.[^.]+$/);
    expect(keyRow?.encryptedPrivateKey).not.toContain(publicKey);

    await caller.community.push.save({ endpoint, keys });
    await caller.community.push.save({ endpoint, keys });
    const [saved] = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint)).limit(1);
    expect(saved).toMatchObject({ userId: callerUser.id, p256dh: keys.p256dh, auth: keys.auth });
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint))).toHaveLength(1);

    await outsider.community.push.remove({ endpoint });
    expect(await db.select().from(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, callerUser.id)))).toHaveLength(1);
    await caller.community.push.remove({ endpoint });
    expect(await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint))).toHaveLength(0);
  });

  it("rejects push endpoints outside supported HTTPS notification hosts", async () => {
    const caller = appRouter.createCaller(appContext(callerUser));
    await expect(caller.community.push.save({ endpoint: "https://example.com/notify", keys }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});
