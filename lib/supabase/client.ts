import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

export function getSupabaseConfig(): {
  url: string;
  key: string;
  isConfigured: boolean;
} {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "";

  const isConfigured = Boolean(
    url &&
      key &&
      !key.includes("your_key") &&
      !key.includes("placeholder")
  );

  return { url, key, isConfigured };
}

export const isSupabaseConfigured = getSupabaseConfig().isConfigured;

let browserClient: SupabaseClient | null | undefined;

/** Singleton browser Supabase client backed by SSR auth cookies */
export function createClient(): SupabaseClient | null {
  if (browserClient !== undefined) return browserClient;
  const { url, key, isConfigured } = getSupabaseConfig();
  browserClient = isConfigured ? createBrowserClient(url, key) : null;
  return browserClient;
}
