import { boolean, index, int, mysqlEnum, mysqlTable, primaryKey, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/mysql-core";

export const authUsers = mysqlTable("auth_users", {
  id: varchar("id", { length: 255 }).primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  username: varchar("username", { length: 32 }).notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  role: mysqlEnum("role", ["admin", "member"]).default("member").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({ usernameUnique: uniqueIndex("auth_users_username_uq").on(table.username), emailUnique: uniqueIndex("auth_users_email_uq").on(table.email) }));

export const authSessions = mysqlTable("auth_sessions", {
  id: varchar("id", { length: 255 }).primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: varchar("token", { length: 255 }).notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  ipAddress: varchar("ip_address", { length: 255 }),
  userAgent: text("user_agent"),
  userId: varchar("user_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
});
export const authAccounts = mysqlTable("auth_accounts", {
  id: varchar("id", { length: 255 }).primaryKey(),
  accountId: varchar("account_id", { length: 255 }).notNull(),
  providerId: varchar("provider_id", { length: 255 }).notNull(),
  userId: varchar("user_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});
export const authVerifications = mysqlTable("auth_verifications", {
  id: varchar("id", { length: 255 }).primaryKey(),
  identifier: varchar("identifier", { length: 255 }).notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const appSetup = mysqlTable("app_setup", {
  id: int("id").primaryKey(),
  adminUserId: varchar("admin_user_id", { length: 255 }).references(() => authUsers.id, { onDelete: "set null" }),
});
export const chatSpaces = mysqlTable("chat_spaces", {
  id: varchar("id", { length: 21 }).primaryKey(),
  name: varchar("name", { length: 64 }).notNull(),
  description: varchar("description", { length: 240 }).notNull().default("A little corner for your people"),
  joinMode: mysqlEnum("join_mode", ["everyone", "selected"]).notNull(),
  ownerId: varchar("owner_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const spaceMembers = mysqlTable("space_members", {
  spaceId: varchar("space_id", { length: 21 }).notNull().references(() => chatSpaces.id, { onDelete: "cascade" }),
  userId: varchar("user_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  role: mysqlEnum("role", ["owner", "moderator", "member"]).default("member").notNull(),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
  bannedAt: timestamp("banned_at"),
}, (table) => ({ pk: primaryKey({ columns: [table.spaceId, table.userId] }), userIdx: index("space_members_user_idx").on(table.userId) }));
export const chatMessages = mysqlTable("chat_messages", {
  id: varchar("id", { length: 21 }).primaryKey(),
  spaceId: varchar("space_id", { length: 21 }).notNull().references(() => chatSpaces.id, { onDelete: "cascade" }),
  channel: varchar("channel", { length: 40 }).notNull().default("general"),
  userId: varchar("user_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  body: varchar("body", { length: 2000 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({ channelCreatedIdx: index("chat_messages_channel_created_idx").on(table.spaceId, table.channel, table.createdAt) }));
export const directThreads = mysqlTable("direct_threads", {
  id: varchar("id", { length: 21 }).primaryKey(),
  memberLowId: varchar("member_low_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  memberHighId: varchar("member_high_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({ participantsUnique: uniqueIndex("direct_threads_participants_uq").on(table.memberLowId, table.memberHighId) }));
export const directMessages = mysqlTable("direct_messages", {
  id: varchar("id", { length: 21 }).primaryKey(),
  threadId: varchar("thread_id", { length: 21 }).notNull().references(() => directThreads.id, { onDelete: "cascade" }),
  senderId: varchar("sender_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  body: varchar("body", { length: 2000 }).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({ threadCreatedIdx: index("direct_messages_thread_created_idx").on(table.threadId, table.createdAt) }));
export const friendLinks = mysqlTable("friend_links", {
  id: varchar("id", { length: 21 }).primaryKey(),
  requesterId: varchar("requester_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  targetId: varchar("target_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  status: mysqlEnum("status", ["pending", "accepted", "declined", "blocked"]).default("pending").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({ pairUnique: uniqueIndex("friend_links_pair_uq").on(table.requesterId, table.targetId), targetIdx: index("friend_links_target_status_idx").on(table.targetId, table.status) }));

export const callSessions = mysqlTable("call_sessions", {
  id: varchar("id", { length: 21 }).primaryKey(),
  callerId: varchar("caller_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  calleeId: varchar("callee_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  mediaType: mysqlEnum("media_type", ["audio", "video"]).notNull(),
  status: mysqlEnum("status", ["ringing", "accepted", "declined", "ended", "missed"]).default("ringing").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
}, (table) => ({ calleeStatusIdx: index("call_sessions_callee_status_idx").on(table.calleeId, table.status, table.createdAt), callerStatusIdx: index("call_sessions_caller_status_idx").on(table.callerId, table.status, table.createdAt) }));

export const callSignals = mysqlTable("call_signals", {
  id: int("id").autoincrement().primaryKey(),
  callId: varchar("call_id", { length: 21 }).notNull().references(() => callSessions.id, { onDelete: "cascade" }),
  senderId: varchar("sender_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  kind: mysqlEnum("kind", ["offer", "answer", "candidate", "hangup"]).notNull(),
  payload: text("payload"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({ callIdIdx: index("call_signals_call_id_idx").on(table.callId, table.id) }));

export const pushKeyring = mysqlTable("push_keyring", {
  id: int("id").primaryKey(),
  publicKey: varchar("public_key", { length: 200 }).notNull(),
  encryptedPrivateKey: text("encrypted_private_key").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: varchar("id", { length: 21 }).primaryKey(),
  userId: varchar("user_id", { length: 255 }).notNull().references(() => authUsers.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  endpointHash: varchar("endpoint_hash", { length: 64 }).notNull(),
  p256dh: varchar("p256dh", { length: 200 }).notNull(),
  auth: varchar("auth", { length: 100 }).notNull(),
  userAgent: varchar("user_agent", { length: 255 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({ endpointUnique: uniqueIndex("push_subscriptions_endpoint_hash_uq").on(table.endpointHash), userIdx: index("push_subscriptions_user_idx").on(table.userId) }));

// Legacy OAuth table stays in place for non-destructive compatibility. New logins use Better Auth tables above.
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  teamRole: varchar("teamRole", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});
export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
