import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseConfig } from "@/lib/supabase/client";

/**
 * Next.js 16 proxy (replaces middleware.ts) for Supabase SSR session refresh
 * and route protection:
 * - Unauthenticated page requests redirect to /login
 * - Authenticated visitors on /login redirect to /
 * - /api/* routes pass through with refreshed cookies and enforce auth inside handlers
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isLoginRoute = pathname === "/login" || pathname.startsWith("/login/");
  const isApiRoute = pathname.startsWith("/api/");

  const { url, key, isConfigured } = getSupabaseConfig();
  if (!isConfigured) {
    if (!isLoginRoute && !isApiRoute) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return NextResponse.next({ request });
  }

  const requestHeaders = new Headers(request.headers);
  // Strip any client-supplied internal auth headers to prevent spoofing
  requestHeaders.delete("x-leadflow-user-id");
  requestHeaders.delete("x-leadflow-user-email");
  requestHeaders.delete("x-leadflow-user-name");

  let response = NextResponse.next({ request: { headers: requestHeaders } });

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request: { headers: requestHeaders } });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([headerKey, headerValue]) => {
          response.headers.set(headerKey, headerValue);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isLoginRoute && !isApiRoute) {
    const loginUrl = new URL("/login", request.url);
    return NextResponse.redirect(loginUrl);
  }

  if (user && isLoginRoute) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (user && !isLoginRoute && !isApiRoute) {
    requestHeaders.set("x-leadflow-user-id", user.id);
    if (user.email) requestHeaders.set("x-leadflow-user-email", user.email);
    if (typeof user.user_metadata?.full_name === "string") {
      requestHeaders.set("x-leadflow-user-name", user.user_metadata.full_name);
    }
    const existingCookies = response.cookies.getAll();
    response = NextResponse.next({ request: { headers: requestHeaders } });
    existingCookies.forEach((c) => response.cookies.set(c));
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
