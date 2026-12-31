export type ApifyKeyStatus =
  | "active"
  | "low_balance"
  | "exhausted"
  | "invalid_token"
  | "rate_limited"
  | "temporarily_unavailable"
  | "unverified";

export interface ApifyKeySummary {
  index: number;
  source: "env" | "custom";
  maskedToken: string;
  accountId: string | null;
  username: string | null;
  plan: string | null;
  status: ApifyKeyStatus;
  monthlyLimitUsd: number | null;
  monthlyUsageUsd: number | null;
  remainingUsd: number | null;
  cycleStartAt: string | null;
  cycleEndAt: string | null;
  lastCheckedAt: string;
  lastError: string | null;
  duplicateOf?: string | null;
}

export type ScrapeErrorCategory =
  | "insufficient_credits"
  | "invalid_auth"
  | "rate_limited"
  | "invalid_input"
  | "actor_failed"
  | "timeout"
  | "network_error"
  | "invalid_response"
  | "empty_results"
  | "duplicate_active_job"
  | "spending_limit_exceeded"
  | "cancelled"
  | "unknown";

export interface ClassifiedScrapeError {
  category: ScrapeErrorCategory;
  httpStatus: number;
  message: string;
  shouldRotateToHealthyAccount: boolean;
}

export type FetchLike = typeof fetch;

const KEY_CACHE_TTL_MS = 60_000;
const LOW_BALANCE_THRESHOLD_USD = 0.5;
const ESTIMATED_USD_PER_PLACE = 0.005;

interface CachedKeyEntry {
  summary: Omit<ApifyKeySummary, "index" | "source" | "duplicateOf">;
  expiresAt: number;
}

const keyStatusCache = new Map<string, CachedKeyEntry>();

export function clearApifyKeyCache(): void {
  keyStatusCache.clear();
}

export function maskToken(token: string): string {
  const clean = token.trim();
  if (clean.length <= 8) return "****";
  if (clean.length <= 16) {
    return `${clean.slice(0, 4)}...${clean.slice(-3)}`;
  }
  return `${clean.slice(0, 12)}...${clean.slice(-4)}`;
}

export function isValidApifyKey(key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return false;
  if (
    trimmed.includes("PASTE_YOUR_") ||
    trimmed.includes("your_apify") ||
    trimmed === "apify_api_key1" ||
    trimmed === "apify_api_key2" ||
    trimmed === "apify_api_key3"
  ) {
    return false;
  }
  return trimmed.length > 10;
}

/** Strips any full Apify token occurrences from error strings before returning or logging. */
export function redactTokens(input: string, extraTokens: string[] = []): string {
  let out = input.replace(/apify_api_[A-Za-z0-9_-]{8,}/g, (m) => maskToken(m));
  for (const tok of extraTokens) {
    const t = tok.trim();
    if (t.length > 8 && out.includes(t)) {
      out = out.split(t).join(maskToken(t));
    }
  }
  return out;
}

/**
 * Estimates Apify Google Maps scraper cost (~$0.005/place).
 * Clearly distinct from Apify's actual billed `usageTotalUsd`.
 */
export function estimateScrapeCostUsd(maxResults: number): number {
  const clamped = Math.min(Math.max(Math.trunc(maxResults) || 20, 1), 500);
  return Number((clamped * ESTIMATED_USD_PER_PLACE).toFixed(3));
}

export function splitScrapeChunks(maxResults: number, chunkSize = 100): number[] {
  const safeMax = Math.min(Math.max(Math.trunc(maxResults) || 20, 1), 500);
  const safeChunk = Math.max(1, Math.trunc(chunkSize));
  const chunks: number[] = [];
  let remaining = safeMax;
  while (remaining > 0) {
    const next = Math.min(remaining, safeChunk);
    chunks.push(next);
    remaining -= next;
  }
  return chunks;
}

export const MIN_STARS_NUMERIC: Record<
  "two" | "twoAndHalf" | "three" | "threeAndHalf" | "four" | "fourAndHalf",
  number
> = {
  two: 2,
  twoAndHalf: 2.5,
  three: 3,
  threeAndHalf: 3.5,
  four: 4,
  fourAndHalf: 4.5,
};

const SOCIAL_ONLY_HOSTS = [
  "instagram.com",
  "facebook.com",
  "fb.com",
  "fb.me",
  "wa.me",
  "whatsapp.com",
  "linktr.ee",
  "youtube.com",
  "youtu.be",
  "t.me",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "g.page",
  "maps.app.goo.gl",
  "business.site",
  "justdial.com",
  "indiamart.com",
];

/** Returns true only if the URL points to a standalone website (not a social/link-in-bio page). */
export function hasRealWebsite(rawUrl?: string | null): boolean {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) return false;
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, "");
    return !SOCIAL_ONLY_HOSTS.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return trimmed.length > 0;
  }
}

export async function verifyApifyToken(
  rawToken: string,
  options?: {
    fetchImpl?: FetchLike;
    forceRefresh?: boolean;
    timeoutMs?: number;
  }
): Promise<Omit<ApifyKeySummary, "index" | "source" | "duplicateOf">> {
  const token = rawToken.trim();
  const maskedToken = maskToken(token);
  const nowIso = new Date().toISOString();

  if (!options?.forceRefresh) {
    const cached = keyStatusCache.get(token);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.summary;
    }
  }

  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 6000;
  const headers = { Authorization: `Bearer ${token}` };

  let meRes: Response;
  try {
    meRes = await fetchFn("https://api.apify.com/v2/users/me", {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === "TimeoutError";
    return {
      maskedToken,
      accountId: null,
      username: null,
      plan: null,
      status: "temporarily_unavailable",
      monthlyLimitUsd: null,
      monthlyUsageUsd: null,
      remainingUsd: null,
      cycleStartAt: null,
      cycleEndAt: null,
      lastCheckedAt: nowIso,
      lastError: isTimeout ? "Apify account check timed out" : "Network error checking Apify account",
    };
  }

  if (meRes.status === 401 || meRes.status === 403) {
    const summary: Omit<ApifyKeySummary, "index" | "source" | "duplicateOf"> = {
      maskedToken,
      accountId: null,
      username: null,
      plan: null,
      status: "invalid_token",
      monthlyLimitUsd: null,
      monthlyUsageUsd: null,
      remainingUsd: null,
      cycleStartAt: null,
      cycleEndAt: null,
      lastCheckedAt: nowIso,
      lastError: `Invalid or revoked token (HTTP ${meRes.status})`,
    };
    keyStatusCache.set(token, { summary, expiresAt: Date.now() + KEY_CACHE_TTL_MS });
    return summary;
  }

  if (meRes.status === 429) {
    return {
      maskedToken,
      accountId: null,
      username: null,
      plan: null,
      status: "rate_limited",
      monthlyLimitUsd: null,
      monthlyUsageUsd: null,
      remainingUsd: null,
      cycleStartAt: null,
      cycleEndAt: null,
      lastCheckedAt: nowIso,
      lastError: "Apify API rate limit reached (HTTP 429)",
    };
  }

  if (!meRes.ok) {
    return {
      maskedToken,
      accountId: null,
      username: null,
      plan: null,
      status: "temporarily_unavailable",
      monthlyLimitUsd: null,
      monthlyUsageUsd: null,
      remainingUsd: null,
      cycleStartAt: null,
      cycleEndAt: null,
      lastCheckedAt: nowIso,
      lastError: `Apify account endpoint returned HTTP ${meRes.status}`,
    };
  }

  let meJson: {
    data?: {
      id?: string;
      username?: string;
      plan?: { id?: string; maxMonthlyUsageUsd?: number };
    };
  } = {};
  try {
    meJson = (await meRes.json()) as typeof meJson;
  } catch {
    return {
      maskedToken,
      accountId: null,
      username: null,
      plan: null,
      status: "unverified",
      monthlyLimitUsd: null,
      monthlyUsageUsd: null,
      remainingUsd: null,
      cycleStartAt: null,
      cycleEndAt: null,
      lastCheckedAt: nowIso,
      lastError: "Invalid JSON from /v2/users/me",
    };
  }

  const accountId = meJson.data?.id ?? null;
  const username = meJson.data?.username ?? null;
  const plan = meJson.data?.plan?.id ?? null;
  const planLimit =
    typeof meJson.data?.plan?.maxMonthlyUsageUsd === "number" &&
    Number.isFinite(meJson.data.plan.maxMonthlyUsageUsd)
      ? meJson.data.plan.maxMonthlyUsageUsd
      : null;

  // Query /v2/users/me/limits for actual usage & cycle dates
  let limitsRes: Response | null = null;
  try {
    limitsRes = await fetchFn("https://api.apify.com/v2/users/me/limits", {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    limitsRes = null;
  }

  if (!limitsRes || !limitsRes.ok) {
    const status: ApifyKeyStatus =
      limitsRes?.status === 429 ? "rate_limited" : "unverified";
    return {
      maskedToken,
      accountId,
      username,
      plan,
      status,
      monthlyLimitUsd: planLimit,
      monthlyUsageUsd: null,
      remainingUsd: null,
      cycleStartAt: null,
      cycleEndAt: null,
      lastCheckedAt: nowIso,
      lastError: limitsRes
        ? `Could not verify balance (/v2/users/me/limits HTTP ${limitsRes.status})`
        : "Could not verify balance (/v2/users/me/limits unreachable)",
    };
  }

  let limitsJson: {
    data?: {
      limits?: { maxMonthlyUsageUsd?: number };
      current?: { monthlyUsageUsd?: number };
      monthlyUsageCycle?: { startAt?: string; endAt?: string };
    };
  } = {};
  try {
    limitsJson = (await limitsRes.json()) as typeof limitsJson;
  } catch {
    return {
      maskedToken,
      accountId,
      username,
      plan,
      status: "unverified",
      monthlyLimitUsd: planLimit,
      monthlyUsageUsd: null,
      remainingUsd: null,
      cycleStartAt: null,
      cycleEndAt: null,
      lastCheckedAt: nowIso,
      lastError: "Invalid JSON from /v2/users/me/limits",
    };
  }

  const rawLimit = limitsJson.data?.limits?.maxMonthlyUsageUsd ?? planLimit;
  const rawUsage = limitsJson.data?.current?.monthlyUsageUsd;
  const cycleStartAt = limitsJson.data?.monthlyUsageCycle?.startAt ?? null;
  const cycleEndAt = limitsJson.data?.monthlyUsageCycle?.endAt ?? null;

  if (
    typeof rawLimit !== "number" ||
    !Number.isFinite(rawLimit) ||
    typeof rawUsage !== "number" ||
    !Number.isFinite(rawUsage)
  ) {
    return {
      maskedToken,
      accountId,
      username,
      plan,
      status: "unverified",
      monthlyLimitUsd: typeof rawLimit === "number" && Number.isFinite(rawLimit) ? rawLimit : null,
      monthlyUsageUsd: null,
      remainingUsd: null,
      cycleStartAt,
      cycleEndAt,
      lastCheckedAt: nowIso,
      lastError: "Billing usage fields omitted by Apify limits response",
    };
  }

  const monthlyLimitUsd = Number(rawLimit.toFixed(4));
  const monthlyUsageUsd = Number(Math.max(0, rawUsage).toFixed(4));
  const remainingUsd = Number(Math.max(0, monthlyLimitUsd - monthlyUsageUsd).toFixed(4));

  // Never classify a positive remaining balance as exhausted
  let status: ApifyKeyStatus;
  if (remainingUsd <= 0) {
    status = "exhausted";
  } else if (
    remainingUsd <= LOW_BALANCE_THRESHOLD_USD ||
    (monthlyLimitUsd > 0 && remainingUsd / monthlyLimitUsd <= 0.1)
  ) {
    status = "low_balance";
  } else {
    status = "active";
  }

  const summary: Omit<ApifyKeySummary, "index" | "source" | "duplicateOf"> = {
    maskedToken,
    accountId,
    username,
    plan,
    status,
    monthlyLimitUsd,
    monthlyUsageUsd,
    remainingUsd,
    cycleStartAt,
    cycleEndAt,
    lastCheckedAt: nowIso,
    lastError: null,
  };
  keyStatusCache.set(token, { summary, expiresAt: Date.now() + KEY_CACHE_TTL_MS });
  return summary;
}

/**
 * Verifies a list of tokens and deduplicates tokens belonging to the same Apify accountId.
 */
export async function verifyTokenPool(
  entries: Array<{ token: string; source: "env" | "custom" }>,
  options?: { fetchImpl?: FetchLike; forceRefresh?: boolean; timeoutMs?: number }
): Promise<{ keys: ApifyKeySummary[]; deduplicatedTokens: string[] }> {
  const results = await Promise.all(
    entries.map((entry) => verifyApifyToken(entry.token, options))
  );

  const seenAccounts = new Map<string, string>();
  const keys: ApifyKeySummary[] = [];
  const deduplicatedTokens: string[] = [];

  for (let i = 0; i < entries.length; i++) {
    const res = results[i];
    let duplicateOf: string | null = null;
    if (res.accountId) {
      const existingMasked = seenAccounts.get(res.accountId);
      if (existingMasked) {
        duplicateOf = existingMasked;
      } else {
        seenAccounts.set(res.accountId, res.maskedToken);
        deduplicatedTokens.push(entries[i].token);
      }
    } else {
      deduplicatedTokens.push(entries[i].token);
    }

    keys.push({
      ...res,
      index: i,
      source: entries[i].source,
      duplicateOf,
    });
  }

  return { keys, deduplicatedTokens };
}

export function classifyApifyError(params: {
  status?: number;
  errorText?: string;
  statusMessage?: string;
  isTimeout?: boolean;
  isNetworkError?: boolean;
  isInvalidJson?: boolean;
}): ClassifiedScrapeError {
  if (params.isTimeout) {
    return {
      category: "timeout",
      httpStatus: 504,
      message: "Scrape request timed out while waiting for Apify. Partial results (if any) were recovered and the remote run was aborted.",
      shouldRotateToHealthyAccount: false,
    };
  }
  if (params.isNetworkError) {
    return {
      category: "network_error",
      httpStatus: 502,
      message: "Network error communicating with Apify.",
      shouldRotateToHealthyAccount: false,
    };
  }
  if (params.isInvalidJson) {
    return {
      category: "invalid_response",
      httpStatus: 502,
      message: "Apify returned an invalid JSON response.",
      shouldRotateToHealthyAccount: false,
    };
  }

  const status = params.status ?? 500;
  const combined = `${params.errorText || ""} ${params.statusMessage || ""}`.toLowerCase();

  if (
    status === 402 ||
    combined.includes("monthly-usage-limit-exceeded") ||
    combined.includes("usage-limit-exceeded") ||
    combined.includes("insufficient-funds") ||
    combined.includes("payment required")
  ) {
    return {
      category: "insufficient_credits",
      httpStatus: 402,
      message: "Apify account monthly credit limit reached.",
      shouldRotateToHealthyAccount: true,
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    combined.includes("user-or-token-not-found") ||
    combined.includes("token is invalid")
  ) {
    return {
      category: "invalid_auth",
      httpStatus: 401,
      message: "Apify API token is invalid or unauthorized.",
      shouldRotateToHealthyAccount: false,
    };
  }

  if (status === 429 || combined.includes("rate-limit-exceeded")) {
    return {
      category: "rate_limited",
      httpStatus: 429,
      message: "Apify rate limit reached. Please wait a moment before retrying.",
      shouldRotateToHealthyAccount: false,
    };
  }

  if (
    status === 400 &&
    (combined.includes("invalid-input") ||
      combined.includes("input") ||
      combined.includes("schema") ||
      combined.includes("required"))
  ) {
    return {
      category: "invalid_input",
      httpStatus: 400,
      message: "Invalid actor input parameters sent to Apify.",
      shouldRotateToHealthyAccount: false,
    };
  }

  if (
    combined.includes("timed-out") ||
    combined.includes("timed out") ||
    status === 408 ||
    status === 504
  ) {
    return {
      category: "timeout",
      httpStatus: 504,
      message: "Apify actor run timed out.",
      shouldRotateToHealthyAccount: false,
    };
  }

  if (
    combined.includes("actor-run-failed") ||
    combined.includes("actor run did not succeed") ||
    combined.includes("status: failed") ||
    combined.includes("aborted")
  ) {
    return {
      category: "actor_failed",
      httpStatus: 502,
      message: params.statusMessage
        ? `Apify actor run failed: ${params.statusMessage}`
        : "Apify actor execution failed.",
      shouldRotateToHealthyAccount: false,
    };
  }

  return {
    category: "unknown",
    httpStatus: status >= 400 ? status : 502,
    message: params.statusMessage || params.errorText || `Apify returned HTTP ${status}`,
    shouldRotateToHealthyAccount: false,
  };
}
