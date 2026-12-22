import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { nanoid } from "nanoid";
import { z } from "zod";
import { appSetup, authUsers, callSessions, callSignals, chatMessages, chatSpaces, directMessages, directThreads, friendLinks, pushSubscriptions, spaceMembers } from "../drizzle/schema";
import { getDb } from "./db";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { getPushPublicKey, newPushSubscriptionId, sendCallPush, subscriptionEndpointHash } from "./push";

async function requireDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Community storage is unavailable." });
  return db;
}
async function hasAccess(spaceId: string, userId: string) {
  const db = await requireDb();
  const [row] = await db.select({ userId: spaceMembers.userId }).from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId), isNull(spaceMembers.bannedAt))).limit(1);
  return Boolean(row);
}
async function canModerateSpace(spaceId: string, userId: string, globalRole: string) {
  if (globalRole === "admin") return true;
  const db = await requireDb();
  const [row] = await db.select({ role: spaceMembers.role }).from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId), isNull(spaceMembers.bannedAt))).limit(1);
  return row?.role === "owner" || row?.role === "moderator";
}

function validPushEndpoint(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  const host = url.hostname.toLowerCase();
  return host === "fcm.googleapis.com" || host.endsWith(".push.services.mozilla.com") || host === "push.services.mozilla.com" || host === "web.push.apple.com" || host.endsWith(".notify.windows.com");
}

export const appRouter = router({
  system: systemRouter,
  auth: router({ me: publicProcedure.query(({ ctx }) => ctx.user) }),
  community: router({
    users: protectedProcedure.query(async ({ ctx }) => {
      const db = await requireDb();
      return db.select({ id: authUsers.id, name: authUsers.name, username: authUsers.username, role: authUsers.role })
        .from(authUsers).orderBy(authUsers.username).limit(200).then((rows) => rows.filter((row) => row.id !== ctx.user.id));
    }),
    friends: router({
      list: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const links = await db.select().from(friendLinks).where(and(
          eq(friendLinks.status, "accepted"),
          or(eq(friendLinks.requesterId, ctx.user.id), eq(friendLinks.targetId, ctx.user.id)),
        ));
        const ids = [...new Set(links.map((item) => item.requesterId === ctx.user.id ? item.targetId : item.requesterId))];
        if (!ids.length) return [];
        return db.select({ id: authUsers.id, name: authUsers.name, username: authUsers.username, role: authUsers.role })
          .from(authUsers).where(inArray(authUsers.id, ids));
      }),
      pending: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const incoming = await db.select({ id: friendLinks.id, createdAt: friendLinks.createdAt, userId: authUsers.id, name: authUsers.name, username: authUsers.username })
          .from(friendLinks).innerJoin(authUsers, eq(authUsers.id, friendLinks.requesterId))
          .where(and(eq(friendLinks.targetId, ctx.user.id), eq(friendLinks.status, "pending"))).orderBy(desc(friendLinks.createdAt));
        const outgoing = await db.select({ id: friendLinks.id, createdAt: friendLinks.createdAt, userId: authUsers.id, name: authUsers.name, username: authUsers.username })
          .from(friendLinks).innerJoin(authUsers, eq(authUsers.id, friendLinks.targetId))
          .where(and(eq(friendLinks.requesterId, ctx.user.id), eq(friendLinks.status, "pending"))).orderBy(desc(friendLinks.createdAt));
        return { incoming, outgoing };
      }),
      request: protectedProcedure.input(z.object({ username: z.string().trim().min(2).max(32).regex(/^[a-zA-Z0-9_.-]+$/) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [target] = await db.select({ id: authUsers.id }).from(authUsers).where(eq(authUsers.username, input.username.toLowerCase())).limit(1);
        if (!target || target.id === ctx.user.id) throw new TRPCError({ code: "NOT_FOUND", message: "No user found with that username." });
        const [forward] = await db.select().from(friendLinks).where(and(eq(friendLinks.requesterId, ctx.user.id), eq(friendLinks.targetId, target.id))).limit(1);
        const [reverse] = await db.select().from(friendLinks).where(and(eq(friendLinks.requesterId, target.id), eq(friendLinks.targetId, ctx.user.id))).limit(1);
        if (forward?.status === "accepted" || reverse?.status === "accepted") throw new TRPCError({ code: "CONFLICT", message: "You're already friends." });
        if (reverse?.status === "pending") throw new TRPCError({ code: "CONFLICT", message: "They already sent you a request. Check your pending requests." });
        if (reverse?.status === "blocked") throw new TRPCError({ code: "FORBIDDEN", message: "This user can't be contacted." });
        if (forward?.status === "pending") return { ok: true };
        if (forward) await db.update(friendLinks).set({ status: "pending" }).where(eq(friendLinks.id, forward.id));
        else await db.insert(friendLinks).values({ id: nanoid(), requesterId: ctx.user.id, targetId: target.id, status: "pending" });
        return { ok: true };
      }),
      respond: protectedProcedure.input(z.object({ id: z.string().min(1), accept: z.boolean() })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await db.update(friendLinks).set({ status: input.accept ? "accepted" : "declined" })
          .where(and(eq(friendLinks.id, input.id), eq(friendLinks.targetId, ctx.user.id), eq(friendLinks.status, "pending")));
        return { ok: true };
      }),
    }),
    dms: router({
      list: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const threads = await db.select().from(directThreads).where(or(
          eq(directThreads.memberLowId, ctx.user.id), eq(directThreads.memberHighId, ctx.user.id),
        )).orderBy(desc(directThreads.createdAt));
        if (!threads.length) return [];
        const peerIds = [...new Set(threads.map((thread) => thread.memberLowId === ctx.user.id ? thread.memberHighId : thread.memberLowId))];
        const peers = await db.select({ id: authUsers.id, name: authUsers.name, username: authUsers.username })
          .from(authUsers).where(inArray(authUsers.id, peerIds));
        const byId = new Map(peers.map((peer) => [peer.id, peer]));
        return threads.map((thread) => ({ id: thread.id, createdAt: thread.createdAt, peer: byId.get(thread.memberLowId === ctx.user.id ? thread.memberHighId : thread.memberLowId) }));
      }),
      open: protectedProcedure.input(z.object({ userId: z.string().min(1) })).mutation(async ({ ctx, input }) => {
        if (input.userId === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "You can't start a chat with yourself." });
        const db = await requireDb();
        const links = await db.select({ id: friendLinks.id }).from(friendLinks).where(and(
          eq(friendLinks.status, "accepted"),
          or(
            and(eq(friendLinks.requesterId, ctx.user.id), eq(friendLinks.targetId, input.userId)),
            and(eq(friendLinks.requesterId, input.userId), eq(friendLinks.targetId, ctx.user.id)),
          ),
        )).limit(1);
        if (!links.length) throw new TRPCError({ code: "FORBIDDEN", message: "Direct messages are available after a friend request is accepted." });
        const [memberLowId, memberHighId] = [ctx.user.id, input.userId].sort();
        let [thread] = await db.select().from(directThreads).where(and(
          eq(directThreads.memberLowId, memberLowId), eq(directThreads.memberHighId, memberHighId),
        )).limit(1);
        if (!thread) {
          const id = nanoid();
          try {
            await db.insert(directThreads).values({ id, memberLowId, memberHighId });
          } catch (error) {
            const code = (error as { code?: string; errno?: number })?.code;
            if (code !== "ER_DUP_ENTRY" && (error as { errno?: number })?.errno !== 1062) throw error;
          }
          [thread] = await db.select().from(directThreads).where(and(
            eq(directThreads.memberLowId, memberLowId), eq(directThreads.memberHighId, memberHighId),
          )).limit(1);
        }
        const [peer] = await db.select({ id: authUsers.id, name: authUsers.name, username: authUsers.username })
          .from(authUsers).where(eq(authUsers.id, input.userId)).limit(1);
        if (!thread || !peer) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Couldn't open the direct conversation." });
        return { id: thread.id, peer };
      }),
      messages: protectedProcedure.input(z.object({ threadId: z.string().min(1) })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        const [thread] = await db.select().from(directThreads).where(and(eq(directThreads.id, input.threadId), or(
          eq(directThreads.memberLowId, ctx.user.id), eq(directThreads.memberHighId, ctx.user.id),
        ))).limit(1);
        if (!thread) throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to this conversation." });
        return db.select({ id: directMessages.id, body: directMessages.body, createdAt: directMessages.createdAt, userId: authUsers.id, name: authUsers.name, username: authUsers.username })
          .from(directMessages).innerJoin(authUsers, eq(authUsers.id, directMessages.senderId))
          .where(eq(directMessages.threadId, input.threadId)).orderBy(desc(directMessages.createdAt)).limit(100);
      }),
      send: protectedProcedure.input(z.object({ threadId: z.string().min(1), body: z.string().trim().min(1).max(2000) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [thread] = await db.select({ id: directThreads.id }).from(directThreads).where(and(eq(directThreads.id, input.threadId), or(
          eq(directThreads.memberLowId, ctx.user.id), eq(directThreads.memberHighId, ctx.user.id),
        ))).limit(1);
        if (!thread) throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to this conversation." });
        const id = nanoid();
        await db.insert(directMessages).values({ id, threadId: input.threadId, senderId: ctx.user.id, body: input.body });
        return { id };
      }),
    }),
    calls: router({
      active: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        const cutoff = new Date(Date.now() - 90_000);
        const keepActive = or(eq(callSessions.status, "accepted"), and(eq(callSessions.status, "ringing"), gte(callSessions.createdAt, cutoff)));
        const [outgoing, incoming] = await Promise.all([
          db.select({ id: callSessions.id, mediaType: callSessions.mediaType, status: callSessions.status, createdAt: callSessions.createdAt, peerId: authUsers.id, peerName: authUsers.name })
            .from(callSessions).innerJoin(authUsers, eq(authUsers.id, callSessions.calleeId))
            .where(and(eq(callSessions.callerId, ctx.user.id), keepActive)).orderBy(desc(callSessions.createdAt)).limit(5),
          db.select({ id: callSessions.id, mediaType: callSessions.mediaType, status: callSessions.status, createdAt: callSessions.createdAt, peerId: authUsers.id, peerName: authUsers.name })
            .from(callSessions).innerJoin(authUsers, eq(authUsers.id, callSessions.callerId))
            .where(and(eq(callSessions.calleeId, ctx.user.id), keepActive)).orderBy(desc(callSessions.createdAt)).limit(5),
        ]);
        return [
          ...outgoing.map((call) => ({ ...call, direction: "outgoing" as const })),
          ...incoming.map((call) => ({ ...call, direction: "incoming" as const })),
        ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 8);
      }),
      events: protectedProcedure.input(z.object({ callId: z.string().min(1).max(21), afterId: z.number().int().min(0).default(0) })).query(async ({ ctx, input }) => {
        const db = await requireDb();
        const [call] = await db.select({ id: callSessions.id, callerId: callSessions.callerId, calleeId: callSessions.calleeId, status: callSessions.status })
          .from(callSessions).where(eq(callSessions.id, input.callId)).limit(1);
        if (!call || (call.callerId !== ctx.user.id && call.calleeId !== ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to this call." });
        const signals = await db.select().from(callSignals).where(and(eq(callSignals.callId, input.callId), gte(callSignals.id, input.afterId + 1)))
          .orderBy(callSignals.id).limit(60);
        return { status: call.status, signals };
      }),
      start: protectedProcedure.input(z.object({ calleeId: z.string().min(1).max(255), mediaType: z.enum(["audio", "video"]), offer: z.string().min(1).max(30_000) })).mutation(async ({ ctx, input }) => {
        if (input.calleeId === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "You can't call yourself." });
        const db = await requireDb();
        const friendship = await db.select({ id: friendLinks.id }).from(friendLinks).where(and(eq(friendLinks.status, "accepted"), or(
          and(eq(friendLinks.requesterId, ctx.user.id), eq(friendLinks.targetId, input.calleeId)),
          and(eq(friendLinks.requesterId, input.calleeId), eq(friendLinks.targetId, ctx.user.id)),
        ))).limit(1);
        if (!friendship.length) throw new TRPCError({ code: "FORBIDDEN", message: "Calls are available between accepted friends." });
        const [callee] = await db.select({ id: authUsers.id }).from(authUsers).where(eq(authUsers.id, input.calleeId)).limit(1);
        if (!callee) throw new TRPCError({ code: "NOT_FOUND", message: "That Forge account no longer exists." });
        const cutoff = new Date(Date.now() - 90_000);
        const keepActive = or(eq(callSessions.status, "accepted"), and(eq(callSessions.status, "ringing"), gte(callSessions.createdAt, cutoff)));
        const existing = await db.select({ id: callSessions.id }).from(callSessions).where(and(keepActive, or(
          and(eq(callSessions.callerId, ctx.user.id), eq(callSessions.calleeId, input.calleeId)),
          and(eq(callSessions.callerId, input.calleeId), eq(callSessions.calleeId, ctx.user.id)),
        ))).limit(1);
        if (existing.length) throw new TRPCError({ code: "CONFLICT", message: "One of you is already in a call together." });
        const id = nanoid();
        await db.transaction(async (tx) => {
          await tx.insert(callSessions).values({ id, callerId: ctx.user.id, calleeId: input.calleeId, mediaType: input.mediaType, status: "ringing" });
          await tx.insert(callSignals).values({ callId: id, senderId: ctx.user.id, kind: "offer", payload: input.offer });
        });
        try { await sendCallPush(input.calleeId, id, ctx.user.name, input.mediaType); }
        catch (error) { console.warn(`[Calls] Push dispatch failed (${(error as { name?: string })?.name ?? "unknown"}).`); }
        return { id };
      }),
      respond: protectedProcedure.input(z.object({ callId: z.string().min(1).max(21), accept: z.boolean(), answer: z.string().min(1).max(30_000).optional() })).mutation(async ({ ctx, input }) => {
        if (input.accept && !input.answer) throw new TRPCError({ code: "BAD_REQUEST", message: "An answer is required to accept this call." });
        const db = await requireDb();
        const [call] = await db.select().from(callSessions).where(and(eq(callSessions.id, input.callId), eq(callSessions.calleeId, ctx.user.id), eq(callSessions.status, "ringing"))).limit(1);
        if (!call) throw new TRPCError({ code: "NOT_FOUND", message: "This call has ended or is no longer available." });
        await db.transaction(async (tx) => {
          await tx.update(callSessions).set({ status: input.accept ? "accepted" : "declined" }).where(and(eq(callSessions.id, input.callId), eq(callSessions.status, "ringing")));
          await tx.insert(callSignals).values({ callId: input.callId, senderId: ctx.user.id, kind: input.accept ? "answer" : "hangup", payload: input.answer ?? null });
        });
        return { ok: true };
      }),
      candidate: protectedProcedure.input(z.object({ callId: z.string().min(1).max(21), candidate: z.string().min(1).max(8000) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [call] = await db.select({ callerId: callSessions.callerId, calleeId: callSessions.calleeId, status: callSessions.status })
          .from(callSessions).where(eq(callSessions.id, input.callId)).limit(1);
        if (!call || (call.callerId !== ctx.user.id && call.calleeId !== ctx.user.id) || (call.status !== "ringing" && call.status !== "accepted")) throw new TRPCError({ code: "FORBIDDEN", message: "This call is no longer active." });
        await db.insert(callSignals).values({ callId: input.callId, senderId: ctx.user.id, kind: "candidate", payload: input.candidate });
        return { ok: true };
      }),
      end: protectedProcedure.input(z.object({ callId: z.string().min(1).max(21) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [call] = await db.select().from(callSessions).where(and(eq(callSessions.id, input.callId), or(eq(callSessions.callerId, ctx.user.id), eq(callSessions.calleeId, ctx.user.id)))).limit(1);
        if (!call) return { ok: true };
        if (call.status === "ringing" || call.status === "accepted") {
          await db.transaction(async (tx) => {
            await tx.update(callSessions).set({ status: "ended" }).where(eq(callSessions.id, input.callId));
            await tx.insert(callSignals).values({ callId: input.callId, senderId: ctx.user.id, kind: "hangup", payload: null });
          });
        }
        return { ok: true };
      }),
    }),
    push: router({
      publicKey: protectedProcedure.query(async () => ({ publicKey: await getPushPublicKey() })),
      save: protectedProcedure.input(z.object({ endpoint: z.string().url().max(2048), keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }) })).mutation(async ({ ctx, input }) => {
        if (!validPushEndpoint(input.endpoint)) throw new TRPCError({ code: "BAD_REQUEST", message: "This browser's push provider isn't supported by Forge yet." });
        const db = await requireDb();
        const endpointHash = subscriptionEndpointHash(input.endpoint);
        await db.insert(pushSubscriptions).values({ id: newPushSubscriptionId(), userId: ctx.user.id, endpoint: input.endpoint, endpointHash, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: null })
          .onDuplicateKeyUpdate({ set: { userId: ctx.user.id, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: null } });
        return { ok: true };
      }),
      remove: protectedProcedure.input(z.object({ endpoint: z.string().url().max(2048) })).mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, ctx.user.id), eq(pushSubscriptions.endpointHash, subscriptionEndpointHash(input.endpoint))));
        return { ok: true };
      }),
    }),
    spaces: router({
      list: protectedProcedure.query(async ({ ctx }) => {
        const db = await requireDb();
        return db.select({ id: chatSpaces.id, name: chatSpaces.name, description: chatSpaces.description, joinMode: chatSpaces.joinMode, ownerId: chatSpaces.ownerId, joinedAt: spaceMembers.joinedAt, role: spaceMembers.role })
          .from(spaceMembers).innerJoin(chatSpaces, eq(chatSpaces.id, spaceMembers.spaceId))
          .where(and(eq(spaceMembers.userId, ctx.user.id), isNull(spaceMembers.bannedAt))).orderBy(desc(chatSpaces.createdAt));
      }),
      create: adminProcedure.input(z.object({ name: z.string().trim().min(2).max(64), description: z.string().trim().max(240).default("A little corner for your people"), joinMode: z.enum(["everyone", "selected"]), inviteUserIds: z.array(z.string().min(1)).max(200).default([]) })).mutation(async ({ ctx, input }) => {
        if (input.joinMode === "selected" && input.inviteUserIds.length === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Choose at least one person, or select everyone." });
        const db = await requireDb();
        const id = nanoid();
        const invited = input.joinMode === "everyone"
          ? await db.select({ id: authUsers.id }).from(authUsers)
          : await db.select({ id: authUsers.id }).from(authUsers).where(inArray(authUsers.id, input.inviteUserIds));
        if (input.joinMode === "selected" && invited.length !== new Set(input.inviteUserIds).size) throw new TRPCError({ code: "BAD_REQUEST", message: "One or more selected accounts no longer exist." });
        await db.transaction(async (tx) => {
          await tx.insert(chatSpaces).values({ id, name: input.name, description: input.description, joinMode: input.joinMode, ownerId: ctx.user.id });
          const members = [...new Set([ctx.user.id, ...invited.map((user) => user.id)])];
          await tx.insert(spaceMembers).values(members.map((userId) => ({ spaceId: id, userId, role: userId === ctx.user.id ? "owner" as const : "member" as const })));
        });
        return { id };
      }),
      members: protectedProcedure.input(z.object({ spaceId: z.string().min(1) })).query(async ({ ctx, input }) => {
        if (!await hasAccess(input.spaceId, ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to this server." });
        const db = await requireDb();
        return db.select({ id: authUsers.id, name: authUsers.name, username: authUsers.username, globalRole: authUsers.role, role: spaceMembers.role, bannedAt: spaceMembers.bannedAt })
          .from(spaceMembers).innerJoin(authUsers, eq(authUsers.id, spaceMembers.userId))
          .where(eq(spaceMembers.spaceId, input.spaceId)).orderBy(authUsers.username);
      }),
      messages: protectedProcedure.input(z.object({ spaceId: z.string().min(1), channel: z.string().trim().min(1).max(40).default("general") })).query(async ({ ctx, input }) => {
        if (!await hasAccess(input.spaceId, ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to this server." });
        const db = await requireDb();
        return db.select({ id: chatMessages.id, body: chatMessages.body, channel: chatMessages.channel, createdAt: chatMessages.createdAt, userId: authUsers.id, name: authUsers.name, username: authUsers.username, role: authUsers.role })
          .from(chatMessages).innerJoin(authUsers, eq(authUsers.id, chatMessages.userId))
          .where(and(eq(chatMessages.spaceId, input.spaceId), eq(chatMessages.channel, input.channel))).orderBy(desc(chatMessages.createdAt)).limit(100);
      }),
      send: protectedProcedure.input(z.object({ spaceId: z.string().min(1), channel: z.string().trim().min(1).max(40).default("general"), body: z.string().trim().min(1).max(2000) })).mutation(async ({ ctx, input }) => {
        if (!await hasAccess(input.spaceId, ctx.user.id)) throw new TRPCError({ code: "FORBIDDEN", message: "You don't have access to this server." });
        const db = await requireDb();
        const id = nanoid();
        await db.insert(chatMessages).values({ id, spaceId: input.spaceId, channel: input.channel, userId: ctx.user.id, body: input.body });
        return { id };
      }),
      audit: protectedProcedure.input(z.object({ spaceId: z.string().min(1), limit: z.number().int().min(1).max(200).default(100) })).query(async ({ ctx, input }) => {
        if (!await canModerateSpace(input.spaceId, ctx.user.id, ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "Only this server's owner, moderators, or an app admin can review its message history." });
        const db = await requireDb();
        return db.select({ id: chatMessages.id, body: chatMessages.body, channel: chatMessages.channel, createdAt: chatMessages.createdAt, userId: authUsers.id, name: authUsers.name, username: authUsers.username, spaceName: chatSpaces.name })
          .from(chatMessages).innerJoin(authUsers, eq(authUsers.id, chatMessages.userId)).innerJoin(chatSpaces, eq(chatSpaces.id, chatMessages.spaceId))
          .where(eq(chatMessages.spaceId, input.spaceId)).orderBy(desc(chatMessages.createdAt)).limit(input.limit);
      }),
      ban: protectedProcedure.input(z.object({ spaceId: z.string().min(1), userId: z.string().min(1), banned: z.boolean() })).mutation(async ({ ctx, input }) => {
        if (input.userId === ctx.user.id) throw new TRPCError({ code: "BAD_REQUEST", message: "You can't ban your own account." });
        if (!await canModerateSpace(input.spaceId, ctx.user.id, ctx.user.role)) throw new TRPCError({ code: "FORBIDDEN", message: "Only this server's owner, moderators, or an app admin can manage bans." });
        const db = await requireDb();
        const [target] = await db.select({ memberRole: spaceMembers.role, globalRole: authUsers.role }).from(spaceMembers)
          .innerJoin(authUsers, eq(authUsers.id, spaceMembers.userId))
          .where(and(eq(spaceMembers.spaceId, input.spaceId), eq(spaceMembers.userId, input.userId))).limit(1);
        if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "That user is not a member of this server." });
        if (target.memberRole === "owner") throw new TRPCError({ code: "FORBIDDEN", message: "A server owner can't be banned from their own server." });
        if (target.globalRole === "admin" && ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only an app admin can ban another app admin." });
        await db.update(spaceMembers).set({ bannedAt: input.banned ? new Date() : null })
          .where(and(eq(spaceMembers.spaceId, input.spaceId), eq(spaceMembers.userId, input.userId)));
        return { ok: true };
      }),
    }),
    auditAll: adminProcedure.input(z.object({ limit: z.number().int().min(1).max(200).default(100) })).query(async ({ input }) => {
      const db = await requireDb();
      return db.select({ id: chatMessages.id, body: chatMessages.body, channel: chatMessages.channel, createdAt: chatMessages.createdAt, userId: authUsers.id, name: authUsers.name, username: authUsers.username, spaceName: chatSpaces.name })
        .from(chatMessages).innerJoin(authUsers, eq(authUsers.id, chatMessages.userId)).innerJoin(chatSpaces, eq(chatSpaces.id, chatMessages.spaceId))
        .orderBy(desc(chatMessages.createdAt)).limit(input.limit);
    }),
    setup: publicProcedure.query(async () => {
      const db = await requireDb();
      const [setup] = await db.select({ adminUserId: appSetup.adminUserId }).from(appSetup).where(eq(appSetup.id, 1)).limit(1);
      return { adminClaimed: Boolean(setup?.adminUserId) };
    }),
  }),
});
export type AppRouter = typeof appRouter;
