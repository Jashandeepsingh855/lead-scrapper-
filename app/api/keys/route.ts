import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import {
  isValidApifyKey,
  verifyApifyToken,
  verifyTokenPool,
  type ApifyKeySummary,
} from "@/lib/apify";

function collectEnvTokens(): Array<{ token: string; source: "env" }> {
  const seen = new Set<string>();
  const out: Array<{ token: string; source: "env" }> = [];
  const envRaw = [
    process.env.APIFY_KEYS || "",
    process.env.APIFY_API_TOKENS || "",
    process.env.APIFY_API_TOKEN || "",
  ].join(",");

  for (const part of envRaw.split(/[\r\n,;]+/)) {
    const k = part.trim();
    if (isValidApifyKey(k) && !seen.has(k)) {
      seen.add(k);
      out.push({ token: k, source: "env" });
    }
  }
  return out;
}

export async function buildKeysAuditResponse(
  customTokens: string[] = [],
  forceRefresh = false
): Promise<{
  totalConfigured: number;
  uniqueAccounts: number;
  keys: ApifyKeySummary[];
}> {
  const envEntries = collectEnvTokens();
  const seen = new Set(envEntries.map((e) => e.token));
  const combined: Array<{ token: string; source: "env" | "custom" }> = [...envEntries];

  for (const raw of customTokens) {
    const k = typeof raw === "string" ? raw.trim() : "";
    if (isValidApifyKey(k) && !seen.has(k)) {
      seen.add(k);
      combined.push({ token: k, source: "custom" });
    }
  }

  const { keys, deduplicatedTokens } = await verifyTokenPool(combined, {
    forceRefresh,
  });

  return {
    totalConfigured: combined.length,
    uniqueAccounts: deduplicatedTokens.length,
    keys,
  };
}

export async function GET(request: NextRequest) {
  try {
    const { errorResponse } = await requireAuthenticatedUser();
    if (errorResponse) return errorResponse;

    const forceRefresh = request.nextUrl.searchParams.get("refresh") === "1";
    const audit = await buildKeysAuditResponse([], forceRefresh);
    return NextResponse.json(audit);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to query keys" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { errorResponse } = await requireAuthenticatedUser();
    if (errorResponse) return errorResponse;

    const body = (await request.json()) as {
      action?: string;
      token?: string;
      customTokens?: string[];
      refresh?: boolean;
    };

    if (body.action === "audit") {
      const customTokens = Array.isArray(body.customTokens) ? body.customTokens : [];
      const audit = await buildKeysAuditResponse(customTokens, Boolean(body.refresh));
      return NextResponse.json(audit);
    }

    const token = body.token?.trim();
    if (!token) {
      return NextResponse.json(
        { error: "Token string is required" },
        { status: 400 }
      );
    }

    const summary = await verifyApifyToken(token, { forceRefresh: true });
    if (summary.status === "invalid_token") {
      return NextResponse.json({
        valid: false,
        status: 401,
        summary,
        error: summary.lastError || "Invalid or revoked Apify token.",
      });
    }

    if (summary.status === "temporarily_unavailable" || summary.status === "rate_limited") {
      return NextResponse.json({
        valid: false,
        status: summary.status === "rate_limited" ? 429 : 503,
        summary,
        error: summary.lastError || "Unable to verify Apify token right now.",
      });
    }

    return NextResponse.json({
      valid: true,
      maskedToken: summary.maskedToken,
      username: summary.username,
      plan: summary.plan || "FREE",
      maxMonthlyUsageUsd: summary.monthlyLimitUsd,
      summary,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Validation error" },
      { status: 500 }
    );
  }
}
