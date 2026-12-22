import { createHmac } from "node:crypto";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { and, eq, isNull } from "drizzle-orm";
import { authAccounts, authSessions, authUsers, authVerifications, appSetup, chatSpaces, spaceMembers } from "../drizzle/schema";
import { getDb } from "./db";
import { ENV } from "./_core/env";

const previewHost = "8328-i43bplye1r82d0bkhext2-6143367d.us5.manus.computer";
const configuredBaseUrl = process.env.FORGECHAT_AUTH_BASE_URL?.trim();
const configuredAllowedHosts = process.env.FORGECHAT_AUTH_ALLOWED_HOSTS?.split(",").map((host) => host.trim()).filter(Boolean) ?? [];
const allowedHosts = [...new Set([previewHost, "*.manus.computer", "*.manus.space", "localhost:*", "127.0.0.1:*", ...configuredAllowedHosts])];
const fallbackBaseUrl = configuredBaseUrl || `https://${previewHost}`;
const fallbackOrigin = new URL(fallbackBaseUrl).origin;
let authPromise: ReturnType<typeof makeAuth> | null = null;

async function makeAuth() {
  const db = await getDb();
  if (!db) throw new Error("The managed database is required for account sign-in.");
  if (!ENV.cookieSecret) throw new Error("The platform runtime signing secret is unavailable.");
  // Keep the Better Auth signing key stable without reusing the starter's session cookie.
  const secret = createHmac("sha256", ENV.cookieSecret).update("forgechat:better-auth:session:v1").digest("hex");
  // Ensure a single first-admin claim slot exists without resetting an established administrator.
  await db.insert(appSetup).values({ id: 1, adminUserId: null }).onDuplicateKeyUpdate({ set: { id: 1 } });
  return betterAuth({
    appName: "Forge Chat Pro",
    baseURL: { allowedHosts, protocol: "auto", fallback: fallbackBaseUrl },
    basePath: "/api/auth",
    trustedOrigins: [...new Set([`https://${previewHost}`, "http://localhost:3000", fallbackOrigin])],
    secret,
    advanced: { trustedProxyHeaders: true, defaultCookieAttributes: { sameSite: "none", secure: true } },
    database: drizzleAdapter(db as never, { provider: "mysql", schema: { auth_users: authUsers, auth_sessions: authSessions, auth_accounts: authAccounts, auth_verifications: authVerifications } }),
    emailAndPassword: { enabled: true, requireEmailVerification: false, minPasswordLength: 10, maxPasswordLength: 128 },
    user: {
      modelName: "auth_users",
      additionalFields: {
        username: { type: "string", required: true, input: true, unique: true },
        role: { type: "string", required: true, defaultValue: "member", input: false },
      },
    },
    session: { modelName: "auth_sessions" },
    account: { modelName: "auth_accounts" },
    verification: { modelName: "auth_verifications" },
    databaseHooks: {
      user: {
        create: {
          after: async (createdUser) => {
            // The first account to sign up while the app is private claims the one-time app-admin slot.
            const claim = await db.update(appSetup).set({ adminUserId: createdUser.id })
              .where(and(eq(appSetup.id, 1), isNull(appSetup.adminUserId)));
            const header = Array.isArray(claim) ? claim[0] : claim;
            if (Number((header as { affectedRows?: number }).affectedRows ?? 0) === 1) {
              await db.update(authUsers).set({ role: "admin" }).where(eq(authUsers.id, createdUser.id));
            }
            const everyoneSpaces = await db.select({ id: chatSpaces.id }).from(chatSpaces).where(eq(chatSpaces.joinMode, "everyone"));
            if (everyoneSpaces.length) {
              await db.insert(spaceMembers).values(everyoneSpaces.map(({ id }) => ({ spaceId: id, userId: createdUser.id, role: "member" as const })));
            }
          },
        },
      },
    },
  });
}

export function getAuth() {
  if (!authPromise) authPromise = makeAuth();
  return authPromise;
}
