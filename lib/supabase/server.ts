import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { getSupabaseConfig } from "./client";

/** Per-request server Supabase client wired to Next.js cookies */
export async function createServerSupabaseClient(): Promise<SupabaseClient | null> {
  const { url, key, isConfigured } = getSupabaseConfig();
  if (!isConfigured) return null;

  const cookieStore = await cookies();

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component where setting cookies is a no-op; proxy.ts handles refresh
        }
      },
    },
  });
}

/** Verify authenticated session inside Route Handlers & Server Components */
export async function requireAuthenticatedUser(): Promise<{
  user: User | null;
  errorResponse: NextResponse | null;
}> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Supabase auth is not configured in .env.local." },
        { status: 401 }
      ),
    };
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Unauthorized. Please sign in at /login." },
        { status: 401 }
      ),
    };
  }

  return { user, errorResponse: null };
}

/**
 * Verify authenticated Supabase session inside Server Components; redirects immediately to /login.
 * Fast-paths using verified headers forwarded by proxy.ts to avoid a duplicate Supabase Auth HTTP call.
 */
export async function requirePageUser(): Promise<User> {
  const hdrs = await headers();
  const proxyUserId = hdrs.get("x-leadflow-user-id");
  if (proxyUserId) {
    const email = hdrs.get("x-leadflow-user-email") || undefined;
    const fullName = hdrs.get("x-leadflow-user-name") || undefined;
    return {
      id: proxyUserId,
      email,
      user_metadata: fullName ? { full_name: fullName } : {},
    } as User;
  }

  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    redirect("/login");
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    redirect("/login");
  }

  return user;
}
