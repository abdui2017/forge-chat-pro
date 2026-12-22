import { fromNodeHeaders } from "better-auth/node";
import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import { getAuth } from "../auth";

export type AppUser = { id: string; name: string; email: string; username: string; role: "admin" | "member" };
export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: AppUser | null;
};

export async function createContext(opts: CreateExpressContextOptions): Promise<TrpcContext> {
  try {
    const auth = await getAuth();
    const session = await auth.api.getSession({ headers: fromNodeHeaders(opts.req.headers) });
    return { req: opts.req, res: opts.res, user: session?.user ? session.user as AppUser : null };
  } catch {
    return { req: opts.req, res: opts.res, user: null };
  }
}
