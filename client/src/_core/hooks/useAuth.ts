import { authClient } from "@/lib/auth-client";

export function useAuth() {
  const session = authClient.useSession();
  const logout = async () => { await authClient.signOut(); };
  return {
    user: session.data?.user ?? null,
    loading: session.isPending,
    isAuthenticated: Boolean(session.data?.user),
    error: session.error ?? null,
    refresh: session.refetch,
    logout,
  };
}
