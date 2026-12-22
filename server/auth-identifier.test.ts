import { describe, expect, it } from "vitest";
import { z } from "zod";
import { toAuthEmailAddress } from "../client/src/lib/auth-identifier";

describe("toAuthEmailAddress", () => {
  it("preserves ordinary addresses while normalizing case and whitespace", async () => {
    await expect(toAuthEmailAddress("  Ada.Lovelace+forge@Example.com  ")).resolves.toBe("ada.lovelace+forge@example.com");
  });

  it("maps arbitrary IDs to stable email-shaped values without exposing the ID", async () => {
    const alias = await toAuthEmailAddress("Abdullah");
    await expect(toAuthEmailAddress(" abdullah ")).resolves.toBe(alias);
    expect(alias).toMatch(/^[a-f0-9]{64}@users\.forge\.invalid$/);
    expect(alias).not.toContain("abdullah");
    expect(z.email().safeParse(alias).success).toBe(true);
  });

  it("also accepts malformed email-shaped text as a sign-in ID", async () => {
    const alias = await toAuthEmailAddress("not-an-address@bad domain");
    expect(alias).toMatch(/^[a-f0-9]{64}@users\.forge\.invalid$/);
    expect(z.email().safeParse(alias).success).toBe(true);
  });

  it("supports long IDs without exceeding the stored email column", async () => {
    const alias = await toAuthEmailAddress("x".repeat(320));
    expect(alias.length).toBeLessThanOrEqual(320);
    expect(z.email().safeParse(alias).success).toBe(true);
  });

  it("rejects an empty identifier", async () => {
    await expect(toAuthEmailAddress("   ")).rejects.toThrow("Enter an email or sign-in ID.");
  });
});
