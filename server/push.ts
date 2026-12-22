import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { pushKeyring, pushSubscriptions } from "../drizzle/schema";
import { getDb } from "./db";
import { ENV } from "./_core/env";

const webPush = createRequire(import.meta.url)("web-push") as typeof import("web-push");

const previewHost = "8328-i43bplye1r82d0bkhext2-6143367d.us5.manus.computer";
let keysPromise: Promise<{ publicKey: string; privateKey: string }> | null = null;

function encryptionKey() {
  if (!ENV.cookieSecret) throw new Error("Push signing key encryption is unavailable.");
  return Buffer.from(hkdfSync("sha256", ENV.cookieSecret, "forgechat-vapid", "private-key-encryption-v1", 32));
}

function encryptPrivateKey(privateKey: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(privateKey, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

function decryptPrivateKey(value: string) {
  const [version, encodedIv, encodedTag, encodedCiphertext] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedTag || !encodedCiphertext) throw new Error("Stored push signing key has an unsupported format.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(encodedIv, "base64url"));
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encodedCiphertext, "base64url")), decipher.final()]).toString("utf8");
}

async function loadVapidKeys() {
  const db = await getDb();
  if (!db) throw new Error("Push notifications require the app database.");
  let [row] = await db.select().from(pushKeyring).where(eq(pushKeyring.id, 1)).limit(1);
  if (!row) {
    const generated = webPush.generateVAPIDKeys();
    await db.insert(pushKeyring).values({ id: 1, publicKey: generated.publicKey, encryptedPrivateKey: encryptPrivateKey(generated.privateKey) })
      .onDuplicateKeyUpdate({ set: { id: 1 } });
    [row] = await db.select().from(pushKeyring).where(eq(pushKeyring.id, 1)).limit(1);
  }
  if (!row) throw new Error("Could not initialize push signing keys.");
  return { publicKey: row.publicKey, privateKey: decryptPrivateKey(row.encryptedPrivateKey) };
}

async function getVapidKeys() {
  if (!keysPromise) keysPromise = loadVapidKeys().catch((error) => { keysPromise = null; throw error; });
  return keysPromise;
}

export async function getPushPublicKey() {
  return (await getVapidKeys()).publicKey;
}

export async function sendCallPush(userId: string, callId: string, callerName: string, mediaType: "audio" | "video") {
  const db = await getDb();
  if (!db) return;
  const subscriptions = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  if (!subscriptions.length) return;
  const keys = await getVapidKeys();
  const subject = process.env.FORGECHAT_AUTH_BASE_URL?.trim() || `https://${previewHost}`;
  webPush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  const payload = JSON.stringify({ type: "incoming-call", callId, callerName, mediaType });
  await Promise.all(subscriptions.map(async (subscription) => {
    const target = { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } };
    try {
      await webPush.sendNotification(target, payload, { TTL: 75, urgency: "high" });
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, subscription.id));
      } else {
        console.warn(`[Push] Call notification delivery failed (${typeof statusCode === "number" ? statusCode : "unknown"}).`);
      }
    }
  }));
}

export function subscriptionEndpointHash(endpoint: string) {
  return createHash("sha256").update(endpoint).digest("hex");
}

export function newPushSubscriptionId() {
  return nanoid();
}
