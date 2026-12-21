import "server-only";

import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createClient as createTokenClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { bearerToken } from "@/server/supabase/bearer";
import { secureCookieOptions } from "@/server/supabase/cookie-options";
import type { Database } from "@/shared/supabase/database.types";

type CookieSet = { name: string; value: string; options: CookieOptions };

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (toSet: CookieSet[]) => {
          try {
            toSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, secureCookieOptions(options))
            );
          } catch {
            // Called from a Server Component, the session refresh in src/proxy.ts handles it.
          }
        },
      },
    }
  );
}

/**
 * The client for a request that may also come from the command line (sign-in by device code, `api/cli/*`). If it carries
 * `Authorization: Bearer`, the header wins: the client gets exactly that token, reads no cookies and sets none (a command line has
 * none, and a browser cookie must not rescue an invalid token). Otherwise it is `createClient()`. The check stays
 * `auth.getUser()` at the auth server: only so is a deleted account out at once, the JWT alone would be valid until it expires.
 * Which routes may use this path is pinned by tests/guards/bearer-routes.test.ts.
 */
export async function createClientForRequest(req: Request) {
  const token = bearerToken(req);
  if (token === null) return createClient();
  return createTokenClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }
  );
}
