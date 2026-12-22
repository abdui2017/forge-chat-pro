const commonEmailPattern = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?\.)+[A-Z]{2,63}$/i;

function isCommonEmail(value: string) {
  const [local, domain, ...rest] = value.split("@");
  return rest.length === 0
    && Boolean(local && domain)
    && value.length <= 254
    && local.length <= 64
    && domain.length <= 253
    && !local.startsWith(".")
    && !local.endsWith(".")
    && !local.includes("..")
    && commonEmailPattern.test(value);
}

/**
 * Better Auth requires an email-shaped value even though Forge does not verify
 * or send email. Preserve ordinary addresses; map any other sign-in ID to a
 * stable reserved .invalid address so the same text works at sign-in later.
 */
export async function toAuthEmailAddress(input: string): Promise<string> {
  const normalized = input.trim().toLowerCase();
  if (!normalized) throw new Error("Enter an email or sign-in ID.");
  if (isCommonEmail(normalized)) return normalized;

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("This browser cannot securely use sign-in IDs. Try a modern browser over HTTPS.");

  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  const localPart = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${localPart}@users.forge.invalid`;
}
