import { randomUUID } from "node:crypto";
import type {
  ScrapedLead,
  ScrapeMinStars,
  ScrapeRequestBody,
  ScrapeResponseBody,
  ScrapeWebsiteFilter,
} from "./types";
import { extractLocationFromQuery } from "./vcf";
import {
  classifyApifyError,
  estimateScrapeCostUsd,
  isValidApifyKey,
  maskToken,
  redactTokens,
  splitScrapeChunks,
  verifyTokenPool,
  type FetchLike,
  type ScrapeErrorCategory,
} from "./apify";

export { splitScrapeChunks };

const REQUESTED_ACTOR_ID = "compass~crawler-google-places";
const CANONICAL_ACTOR_ID = "compass~crawler-google-places";
const DEFAULT_SPENDING_LIMIT_USD = 2.5;
const COMPLETED_CACHE_TTL_MS = 5 * 60_000;
const STALE_LOCK_MS = 90_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_STARTS = 6;

interface ApifyGoogleMapsPlace {
  placeId?: string;
  cid?: string;
  title?: unknown;
  phone?: unknown;
  phoneUnformatted?: unknown;
  address?: unknown;
  categoryName?: unknown;
  totalScore?: unknown;
  rating?: unknown;
  reviewsCount?: unknown;
  reviews_count?: unknown;
  userRatingsTotal?: unknown;
  user_ratings_total?: unknown;
  totalReviews?: unknown;
  reviewCount?: unknown;
  website?: unknown;
  url?: unknown;
}

export interface ActiveScrapeJob {
  jobId: string;
  userId: string;
  signature: string;
  runId: string | null;
  datasetId: string | null;
  token: string | null;
  status: "STARTING" | "RUNNING" | "CANCELLING" | "CANCELLED" | "SUCCEEDED" | "FAILED";
  phase: string;
  startedAt: string;
  startedAtMs: number;
  cancelled: boolean;
}

interface CompletedCacheEntry {
  response: ScrapeResponseBody;
  expiresAt: number;
}

const activeJobsById = new Map<string, ActiveScrapeJob>();
const activeJobsBySignature = new Map<string, string>();
const completedCache = new Map<string, CompletedCacheEntry>();
const userRateTimestamps = new Map<string, number[]>();

export function resetScrapeEngineStateForTests(): void {
  activeJobsById.clear();
  activeJobsBySignature.clear();
  completedCache.clear();
  userRateTimestamps.clear();
}

export function getScrapeJobStatus(jobId: string, userId: string): Omit<ActiveScrapeJob, "token"> | null {
  const job = activeJobsById.get(jobId);
  if (!job || job.userId !== userId) return null;
  const { token: _omit, ...safeJob } = job;
  void _omit;
  return safeJob;
}

async function abortRemoteRun(
  runId: string,
  token: string,
  fetchFn: FetchLike
): Promise<boolean> {
  try {
    const res = await fetchFn(
      `https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}/abort?token=${encodeURIComponent(token)}`,
      { method: "POST", cache: "no-store", signal: AbortSignal.timeout(5000) }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function cancelScrapeJob(
  jobId: string,
  userId: string,
  fetchImpl: FetchLike = fetch
): Promise<{ found: boolean; abortedRemote: boolean; status: string }> {
  const job = activeJobsById.get(jobId);
  if (!job || job.userId !== userId) {
    return { found: false, abortedRemote: false, status: "not_found" };
  }
  job.cancelled = true;
  job.status = "CANCELLING";
  activeJobsById.delete(jobId);
  if (activeJobsBySignature.get(job.signature) === jobId) {
    activeJobsBySignature.delete(job.signature);
  }
  let abortedRemote = false;
  if (job.runId && job.token) {
    abortedRemote = await abortRemoteRun(job.runId, job.token, fetchImpl);
  }
  job.status = "CANCELLED";
  return { found: true, abortedRemote, status: job.status };
}

function normalizeRating(raw: unknown): number | undefined {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 10) / 10 : undefined;
  }
  if (typeof raw === "string") {
    const parsed = Number(raw.replace(/,/g, "").trim());
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 10) / 10 : undefined;
  }
  return undefined;
}

function normalizeReviewCount(place: ApifyGoogleMapsPlace): number | undefined {
  const candidates = [
    place.reviewsCount,
    place.reviews_count,
    place.userRatingsTotal,
    place.user_ratings_total,
    place.totalReviews,
    place.reviewCount,
  ];
  for (const raw of candidates) {
    if (typeof raw === "number" && Number.isFinite(raw)) {
      const intVal = Math.trunc(raw);
      return intVal >= 0 ? intVal : undefined;
    }
    if (typeof raw === "string") {
      const cleaned = raw.replace(/[,\s]/g, "").trim();
      if (!cleaned) continue;
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) {
        const intVal = Math.trunc(parsed);
        return intVal >= 0 ? intVal : undefined;
      }
    }
  }
  return undefined;
}

function normalizePhoneForWhatsApp(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.startsWith("00") && digits.length > 9) {
    return digits.slice(2);
  }
  return digits;
}

function isValidPhone(digits: string): boolean {
  return digits.length >= 7 && digits.length <= 15;
}

export interface ScrapeLeadFilters {
  websiteFilter?: ScrapeWebsiteFilter;
  minStars?: ScrapeMinStars;
  minReviews?: number;
}

const MIN_STARS_NUMERIC: Record<Exclude<ScrapeMinStars, "any">, number> = {
  two: 2,
  twoAndHalf: 2.5,
  three: 3,
  threeAndHalf: 3.5,
  four: 4,
  fourAndHalf: 4.5,
};

function buildScrapeSignature(
  userId: string,
  searchQuery: string,
  maxResults: number,
  filters?: ScrapeLeadFilters
): string {
  const wf = filters?.websiteFilter || "allPlaces";
  const ms = filters?.minStars || "any";
  const mr =
    typeof filters?.minReviews === "number" && filters.minReviews > 0
      ? Math.trunc(filters.minReviews)
      : 0;
  return `${userId}::${searchQuery.toLowerCase()}::${maxResults}::${wf}::${ms}::${mr}`;
}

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
export function hasRealWebsite(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, "");
    return !SOCIAL_ONLY_HOSTS.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return trimmed.length > 0;
  }
}

export function normalizeDatasetItems(
  rawItems: unknown[],
  filters?: ScrapeLeadFilters
): {
  leads: ScrapedLead[];
  totalRaw: number;
  filteredOut: number;
} {
  const seenPhones = new Set<string>();
  const leads: ScrapedLead[] = [];
  const websiteFilter = filters?.websiteFilter || "allPlaces";
  const minStarsValue =
    filters?.minStars && filters.minStars !== "any"
      ? MIN_STARS_NUMERIC[filters.minStars]
      : 0;
  const minReviewsValue =
    typeof filters?.minReviews === "number" && filters.minReviews > 0
      ? Math.trunc(filters.minReviews)
      : 0;

  for (let i = 0; i < rawItems.length; i++) {
    const item = rawItems[i] as ApifyGoogleMapsPlace;
    const title = typeof item?.title === "string" ? item.title.trim() : "";
    const rawUnformatted =
      typeof item?.phoneUnformatted === "string" ? item.phoneUnformatted.trim() : "";
    const rawFormatted = typeof item?.phone === "string" ? item.phone.trim() : "";

    const preferredPhone = rawFormatted || rawUnformatted;
    const whatsappSource = rawUnformatted || rawFormatted;
    const whatsappPhone = normalizePhoneForWhatsApp(whatsappSource);

    if (!title || !preferredPhone || !isValidPhone(whatsappPhone)) {
      continue;
    }
    if (seenPhones.has(whatsappPhone)) {
      continue;
    }

    const website = typeof item.website === "string" ? item.website.trim() : "";
    const isRealSite = hasRealWebsite(website);
    if (websiteFilter === "withoutWebsite" && isRealSite) {
      continue;
    }
    if (websiteFilter === "withWebsite" && !isRealSite) {
      continue;
    }

    const rating = normalizeRating(item.totalScore ?? item.rating);
    const reviewsCount = normalizeReviewCount(item);

    if (minStarsValue > 0 && (rating == null || rating < minStarsValue)) {
      continue;
    }
    if (minReviewsValue > 0 && (reviewsCount == null || reviewsCount < minReviewsValue)) {
      continue;
    }

    seenPhones.add(whatsappPhone);

    leads.push({
      id: item.placeId || item.cid || `lead-${i}-${whatsappPhone}`,
      title,
      phone: preferredPhone,
      whatsappPhone,
      address: typeof item.address === "string" ? item.address : undefined,
      category: typeof item.categoryName === "string" ? item.categoryName : undefined,
      rating,
      reviewsCount,
      website: website || undefined,
      googleMapsUrl: typeof item.url === "string" ? item.url : undefined,
    });
  }

  return {
    leads,
    totalRaw: rawItems.length,
    filteredOut: rawItems.length - leads.length,
  };
}

export function resolveCandidateEntries(
  clientTokens?: string[],
  envTokensOverride?: string[]
): Array<{ token: string; source: "env" | "custom" }> {
  const seen = new Set<string>();
  const out: Array<{ token: string; source: "env" | "custom" }> = [];

  const envSources = envTokensOverride ?? [
    ...(process.env.APIFY_KEYS || "").split(/[\r\n,;]+/),
    ...(process.env.APIFY_API_TOKENS || "").split(/[\r\n,;]+/),
    process.env.APIFY_API_TOKEN || "",
  ];

  for (const raw of envSources) {
    const k = raw.trim();
    if (isValidApifyKey(k) && !seen.has(k)) {
      seen.add(k);
      out.push({ token: k, source: "env" });
    }
  }

  if (Array.isArray(clientTokens)) {
    for (const raw of clientTokens) {
      const k = typeof raw === "string" ? raw.trim() : "";
      if (isValidApifyKey(k) && !seen.has(k)) {
        seen.add(k);
        out.push({ token: k, source: "custom" });
      }
    }
  }

  return out;
}

async function fetchDatasetItems(
  datasetId: string,
  token: string,
  fetchFn: FetchLike,
  offset = 0,
  limit?: number
): Promise<{ ok: boolean; items: unknown[]; invalidJson?: boolean }> {
  try {
    const limitParam = typeof limit === "number" && limit > 0 ? `&limit=${limit}` : "";
    const res = await fetchFn(
      `https://api.apify.com/v2/datasets/${encodeURIComponent(datasetId)}/items?token=${encodeURIComponent(token)}&clean=true&offset=${Math.max(0, offset)}${limitParam}`,
      { cache: "no-store", signal: AbortSignal.timeout(15_000) }
    );
    if (!res.ok) return { ok: false, items: [] };
    try {
      const parsed = (await res.json()) as unknown;
      if (!Array.isArray(parsed)) return { ok: false, items: [], invalidJson: true };
      return { ok: true, items: parsed };
    } catch {
      return { ok: false, items: [], invalidJson: true };
    }
  } catch {
    return { ok: false, items: [] };
  }
}

const DEFAULT_ACTOR_MEMORY_MB = 2048;

export function buildActorPayload(
  searchQuery: string,
  maxResults: number,
  filters?: ScrapeLeadFilters
): Record<string, unknown> {
  const location = extractLocationFromQuery(searchQuery);
  const websiteFilter = filters?.websiteFilter;
  const minStars = filters?.minStars;
  const hasMinReviews =
    typeof filters?.minReviews === "number" && filters.minReviews > 0;
  // Over-fetch 2x (capped at 500) when post-filtering by minReviews so requested lead counts stay full
  const crawlLimit = hasMinReviews ? Math.min(maxResults * 2, 500) : maxResults;
  return {
    searchStringsArray: [searchQuery],
    maxCrawledPlaces: crawlLimit,
    maxCrawledPlacesPerSearch: crawlLimit,
    language: "en",
    skipClosedPlaces: true,
    maxImages: 0,
    maxReviews: 0,
    scrapeReviewerName: false,
    scrapeReviewerId: false,
    scrapeReviewerUrl: false,
    scrapeReviewId: false,
    scrapeReviewUrl: false,
    scrapeResponseFromOwnerText: false,
    scrapeDirectories: false,
    includeWebResults: false,
    ...(websiteFilter && websiteFilter !== "allPlaces" ? { website: websiteFilter } : {}),
    ...(minStars && minStars !== "any" ? { placeMinimumStars: minStars } : {}),
    ...(location ? { locationQuery: location } : {}),
  };
}

async function startActorWithFallback(
  token: string,
  requestPayload: Record<string, unknown>,
  fetchFn: FetchLike
): Promise<Response> {
  const first = await fetchFn(
    `https://api.apify.com/v2/actors/${REQUESTED_ACTOR_ID}/runs?token=${encodeURIComponent(token)}&memory=${DEFAULT_ACTOR_MEMORY_MB}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    }
  );
  if (first.status !== 404) return first;
  return fetchFn(
    `https://api.apify.com/v2/actors/${CANONICAL_ACTOR_ID}/runs?token=${encodeURIComponent(token)}&memory=${DEFAULT_ACTOR_MEMORY_MB}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    }
  );
}

export interface ScrapeEngineOptions {
  fetchImpl?: FetchLike;
  envTokens?: string[];
  signal?: AbortSignal;
  pollIntervalMs?: number;
  maxWaitMs?: number;
  skipRateLimit?: boolean;
  forceVerifyRefresh?: boolean;
}

export async function executeTrackedScrape(
  body: Partial<ScrapeRequestBody>,
  userId: string,
  options?: ScrapeEngineOptions
): Promise<{ status: number; body: ScrapeResponseBody }> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const pollIntervalMs = options?.pollIntervalMs ?? 2000;
  const maxWaitMs = options?.maxWaitMs ?? 240_000;

  const searchQuery =
    typeof body.searchQuery === "string" ? body.searchQuery.trim() : "";
  if (!searchQuery) {
    return {
      status: 400,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        error: "searchQuery is required.",
        errorCategory: "invalid_input",
      },
    };
  }

  const parsedMax = Number(body.maxResults);
  const maxResults = Number.isFinite(parsedMax)
    ? Math.min(Math.max(Math.trunc(parsedMax), 1), 500)
    : 20;

  const estimatedCostUsd = estimateScrapeCostUsd(maxResults);
  const spendingLimitUsd =
    typeof body.maxCostUsd === "number" && Number.isFinite(body.maxCostUsd) && body.maxCostUsd > 0
      ? body.maxCostUsd
      : DEFAULT_SPENDING_LIMIT_USD;

  if (estimatedCostUsd > spendingLimitUsd) {
    return {
      status: 400,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        estimatedCostUsd,
        errorCategory: "spending_limit_exceeded",
        error: `Estimated cost ($${estimatedCostUsd.toFixed(2)}) exceeds your configured spending limit ($${spendingLimitUsd.toFixed(2)}). Lower Max Leads or raise the limit.`,
      },
    };
  }

  const filters: ScrapeLeadFilters = {
    websiteFilter: body.websiteFilter,
    minStars: body.minStars,
    minReviews: body.minReviews,
  };
  const signature = buildScrapeSignature(userId, searchQuery, maxResults, filters);
  const jobId = typeof body.jobId === "string" && body.jobId.trim() ? body.jobId.trim() : randomUUID();

  // Duplicate active job check (auto-evict stale/orphaned locks older than STALE_LOCK_MS)
  const existingSigJobId = activeJobsBySignature.get(signature);
  if (existingSigJobId) {
    const existingJob = activeJobsById.get(existingSigJobId);
    const isStale =
      !existingJob ||
      existingJob.cancelled ||
      Date.now() - existingJob.startedAtMs > STALE_LOCK_MS;
    if (isStale) {
      activeJobsBySignature.delete(signature);
      if (existingJob) activeJobsById.delete(existingSigJobId);
    }
  }
  if (activeJobsBySignature.has(signature) || activeJobsById.has(jobId)) {
    return {
      status: 409,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        jobId: activeJobsBySignature.get(signature) ?? jobId,
        errorCategory: "duplicate_active_job",
        error: "An identical scrape job is already running. Please wait for it to finish or cancel it first.",
      },
    };
  }

  // Reuse recent completed results unless forceFresh is true
  if (!body.forceFresh) {
    const cached = completedCache.get(signature);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        status: 200,
        body: {
          ...cached.response,
          jobId,
          reusedCachedResult: true,
          estimatedCostUsd: 0,
          actualUsageUsd: 0,
          warning: "Reused recent cached scrape results (no Apify credits spent). Enable Force Fresh Scrape to re-crawl.",
        },
      };
    }
  }

  // Per-user rate limit
  if (!options?.skipRateLimit) {
    const now = Date.now();
    const recent = (userRateTimestamps.get(userId) ?? []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS
    );
    if (recent.length >= RATE_LIMIT_MAX_STARTS) {
      return {
        status: 429,
        body: {
          leads: [],
          totalRaw: 0,
          filteredOut: 0,
          errorCategory: "rate_limited",
          error: "Too many scrape requests in a short window. Please wait a minute before starting another crawl.",
        },
      };
    }
    recent.push(now);
    userRateTimestamps.set(userId, recent);
  }

  const candidateEntries = resolveCandidateEntries(body.customApiTokens, options?.envTokens);
  if (candidateEntries.length === 0) {
    return {
      status: 500,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        errorCategory: "invalid_auth",
        error: "No valid Apify API keys found. Add APIFY_KEYS in .env.local or add a key via Key Pool.",
      },
    };
  }

  // Pre-flight verification: deduplicate same-account tokens and skip confirmed exhausted/invalid accounts
  const { keys: verifiedPool, deduplicatedTokens } = await verifyTokenPool(candidateEntries, {
    fetchImpl: fetchFn,
    forceRefresh: options?.forceVerifyRefresh,
  });

  const runnableIndices: number[] = [];
  for (let i = 0; i < verifiedPool.length; i++) {
    const k = verifiedPool[i];
    if (k.duplicateOf) continue;
    if (k.status === "exhausted" || k.status === "invalid_token") continue;
    runnableIndices.push(i);
  }

  if (runnableIndices.length === 0) {
    const allInvalid = verifiedPool.every((k) => k.status === "invalid_token");
    const category: ScrapeErrorCategory = allInvalid ? "invalid_auth" : "insufficient_credits";
    const summaryText = verifiedPool
      .map((k) => `${k.maskedToken}: ${k.status}${k.remainingUsd != null ? ` ($${k.remainingUsd.toFixed(2)} left)` : ""}`)
      .join("; ");
    return {
      status: allInvalid ? 401 : 402,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        totalKeysConfigured: deduplicatedTokens.length,
        errorCategory: category,
        error: allInvalid
          ? `All configured Apify tokens are invalid (${summaryText}).`
          : `All configured Apify accounts have $0.00 remaining credits (${summaryText}).`,
      },
    };
  }

  const job: ActiveScrapeJob = {
    jobId,
    userId,
    signature,
    runId: null,
    datasetId: null,
    token: null,
    status: "STARTING",
    phase: "initializing",
    startedAt: new Date().toISOString(),
    startedAtMs: Date.now(),
    cancelled: false,
  };
  activeJobsById.set(jobId, job);
  activeJobsBySignature.set(signature, jobId);

  const rawTokensList = candidateEntries.map((e) => e.token);
  const requestPayload = buildActorPayload(searchQuery, maxResults, filters);

  let keyRotated = false;
  const startDeadline = Date.now() + maxWaitMs;

  try {
    for (let pos = 0; pos < runnableIndices.length; pos++) {
      const poolIndex = runnableIndices[pos];
      const currentToken = candidateEntries[poolIndex].token;
      const masked = maskToken(currentToken);
      job.token = currentToken;
      job.phase = "starting_actor";

      const isAborted = () => job.cancelled || Boolean(options?.signal?.aborted);
      if (isAborted()) {
        return {
          status: 499,
          body: {
            leads: [],
            totalRaw: 0,
            filteredOut: 0,
            jobId,
            errorCategory: "cancelled",
            error: "Scrape cancelled before actor start.",
          },
        };
      }

      // 1. Start actor run asynchronously
      let startRes: Response;
      try {
        startRes = await startActorWithFallback(currentToken, requestPayload, fetchFn);
      } catch (err) {
        const classified = classifyApifyError({
          isTimeout: err instanceof Error && err.name === "TimeoutError",
          isNetworkError: true,
        });
        return {
          status: classified.httpStatus,
          body: {
            leads: [],
            totalRaw: 0,
            filteredOut: 0,
            jobId,
            errorCategory: classified.category,
            error: redactTokens(classified.message, rawTokensList),
          },
        };
      }

      if (!startRes.ok) {
        const errText = await startRes.text().catch(() => "");
        const classified = classifyApifyError({ status: startRes.status, errorText: errText });
        if (classified.shouldRotateToHealthyAccount && pos < runnableIndices.length - 1) {
          keyRotated = true;
          continue;
        }
        return {
          status: classified.httpStatus,
          body: {
            leads: [],
            totalRaw: 0,
            filteredOut: 0,
            jobId,
            activeKeyIndex: poolIndex,
            activeKeyMasked: masked,
            totalKeysConfigured: deduplicatedTokens.length,
            errorCategory: classified.category,
            error: redactTokens(
              `Apify error on Key #${poolIndex + 1} (${masked}): ${classified.message}`,
              rawTokensList
            ),
          },
        };
      }

      let startJson: {
        data?: { id?: string; defaultDatasetId?: string; status?: string };
      };
      try {
        startJson = (await startRes.json()) as typeof startJson;
      } catch {
        const classified = classifyApifyError({ isInvalidJson: true });
        return {
          status: classified.httpStatus,
          body: {
            leads: [],
            totalRaw: 0,
            filteredOut: 0,
            jobId,
            errorCategory: classified.category,
            error: classified.message,
          },
        };
      }

      const runId = startJson.data?.id;
      const datasetId = startJson.data?.defaultDatasetId;
      if (!runId || !datasetId) {
        const classified = classifyApifyError({ isInvalidJson: true });
        return {
          status: classified.httpStatus,
          body: {
            leads: [],
            totalRaw: 0,
            filteredOut: 0,
            jobId,
            errorCategory: classified.category,
            error: "Apify did not return a run ID and dataset ID.",
          },
        };
      }

      job.runId = runId;
      job.datasetId = datasetId;
      job.status = "RUNNING";
      job.phase = "polling_actor";

      // 2. Bounded polling loop
      while (true) {
        if (isAborted()) {
          await abortRemoteRun(runId, currentToken, fetchFn);
          const partialFetch = await fetchDatasetItems(datasetId, currentToken, fetchFn);
          const normalized = normalizeDatasetItems(partialFetch.items);
          return {
            status: normalized.leads.length > 0 ? 200 : 499,
            body: {
              ...normalized,
              jobId,
              runId,
              datasetId,
              partial: normalized.leads.length > 0,
              estimatedCostUsd,
              errorCategory: "cancelled",
              warning:
                normalized.leads.length > 0
                  ? `Scrape cancelled; recovered ${normalized.leads.length} partial leads and aborted remote run.`
                  : "Scrape cancelled and remote actor run aborted.",
              error: normalized.leads.length > 0 ? undefined : "Scrape cancelled and remote actor run aborted.",
            },
          };
        }

        if (Date.now() > startDeadline) {
          await abortRemoteRun(runId, currentToken, fetchFn);
          const partialFetch = await fetchDatasetItems(datasetId, currentToken, fetchFn);
          const normalized = normalizeDatasetItems(partialFetch.items);
          const classified = classifyApifyError({ isTimeout: true });
          if (normalized.leads.length > 0) {
            return {
              status: 200,
              body: {
                ...normalized,
                jobId,
                runId,
                datasetId,
                partial: true,
                estimatedCostUsd,
                errorCategory: "timeout",
                warning: `Timed out waiting for Apify; aborted remote run and recovered ${normalized.leads.length} partial leads.`,
              },
            };
          }
          return {
            status: classified.httpStatus,
            body: {
              leads: [],
              totalRaw: 0,
              filteredOut: 0,
              jobId,
              runId,
              datasetId,
              estimatedCostUsd,
              errorCategory: "timeout",
              error: classified.message,
            },
          };
        }

        let runRes: Response;
        try {
          runRes = await fetchFn(
            `https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}?token=${encodeURIComponent(currentToken)}`,
            { cache: "no-store", signal: AbortSignal.timeout(10_000) }
          );
        } catch {
          const partialFetch = await fetchDatasetItems(datasetId, currentToken, fetchFn);
          const normalized = normalizeDatasetItems(partialFetch.items);
          const classified = classifyApifyError({ isNetworkError: true });
          return {
            status: normalized.leads.length > 0 ? 200 : classified.httpStatus,
            body: {
              ...normalized,
              jobId,
              runId,
              datasetId,
              partial: normalized.leads.length > 0,
              estimatedCostUsd,
              errorCategory: "network_error",
              error: normalized.leads.length > 0 ? undefined : classified.message,
              warning:
                normalized.leads.length > 0
                  ? `Network error polling run; recovered ${normalized.leads.length} partial leads.`
                  : undefined,
            },
          };
        }

        let runJson: {
          data?: { status?: string; statusMessage?: string; usageTotalUsd?: number };
        };
        try {
          runJson = (await runRes.json()) as typeof runJson;
        } catch {
          const classified = classifyApifyError({ isInvalidJson: true });
          return {
            status: classified.httpStatus,
            body: {
              leads: [],
              totalRaw: 0,
              filteredOut: 0,
              jobId,
              runId,
              datasetId,
              errorCategory: classified.category,
              error: classified.message,
            },
          };
        }

        const runStatus = runJson.data?.status ?? "RUNNING";
        const statusMessage = runJson.data?.statusMessage ?? "";
        const actualUsageUsd =
          typeof runJson.data?.usageTotalUsd === "number" ? runJson.data.usageTotalUsd : null;

        if (runStatus === "SUCCEEDED") {
          job.phase = "fetching_results";
          const datasetRes = await fetchDatasetItems(datasetId, currentToken, fetchFn);
          if (!datasetRes.ok && datasetRes.invalidJson) {
            const classified = classifyApifyError({ isInvalidJson: true });
            return {
              status: classified.httpStatus,
              body: {
                leads: [],
                totalRaw: 0,
                filteredOut: 0,
                jobId,
                runId,
                datasetId,
                actualUsageUsd,
                estimatedCostUsd,
                errorCategory: classified.category,
                error: classified.message,
              },
            };
          }

          const normalized = normalizeDatasetItems(datasetRes.items);
          job.status = "SUCCEEDED";
          job.phase = "completed";

          const successBody: ScrapeResponseBody = {
            ...normalized,
            jobId,
            runId,
            datasetId,
            estimatedCostUsd,
            actualUsageUsd,
            activeKeyIndex: poolIndex,
            activeKeyMasked: masked,
            totalKeysConfigured: deduplicatedTokens.length,
            keyRotated,
            rotationMessage: keyRotated
              ? `Auto-switched to healthy Key #${poolIndex + 1} (${masked}) after credit exhaustion.`
              : undefined,
            ...(normalized.leads.length === 0
              ? {
                  errorCategory: "empty_results" as const,
                  warning: "Scrape succeeded with 0 leads containing valid phone numbers.",
                }
              : {}),
          };

          completedCache.set(signature, {
            response: successBody,
            expiresAt: Date.now() + COMPLETED_CACHE_TTL_MS,
          });

          return { status: 200, body: successBody };
        }

        if (runStatus === "FAILED" || runStatus === "ABORTED" || runStatus === "TIMED-OUT") {
          job.status = "FAILED";
          // Attempt partial dataset recovery before failing
          const partialFetch = await fetchDatasetItems(datasetId, currentToken, fetchFn);
          const normalized = normalizeDatasetItems(partialFetch.items);
          const classified = classifyApifyError({
            status: 400,
            errorText: `Actor run did not succeed (run ID: ${runId}, status: ${runStatus}).`,
            statusMessage,
          });

          if (normalized.leads.length > 0) {
            return {
              status: 200,
              body: {
                ...normalized,
                jobId,
                runId,
                datasetId,
                partial: true,
                estimatedCostUsd,
                actualUsageUsd,
                activeKeyIndex: poolIndex,
                activeKeyMasked: masked,
                errorCategory: classified.category,
                warning: `Apify run ended with ${runStatus}${statusMessage ? ` (${statusMessage})` : ""}, but ${normalized.leads.length} partial leads were recovered.`,
              },
            };
          }

          if (classified.shouldRotateToHealthyAccount && pos < runnableIndices.length - 1) {
            keyRotated = true;
            break; // try next healthy account
          }

          return {
            status: classified.httpStatus,
            body: {
              leads: [],
              totalRaw: 0,
              filteredOut: 0,
              jobId,
              runId,
              datasetId,
              estimatedCostUsd,
              actualUsageUsd,
              activeKeyIndex: poolIndex,
              activeKeyMasked: masked,
              totalKeysConfigured: deduplicatedTokens.length,
              errorCategory: classified.category,
              error: redactTokens(
                `Apify error on Key #${poolIndex + 1} (${masked}): ${classified.message}`,
                rawTokensList
              ),
            },
          };
        }

        if (pollIntervalMs > 0) {
          await new Promise((r) => setTimeout(r, pollIntervalMs));
        }
      }
    }

    return {
      status: 402,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        jobId,
        errorCategory: "insufficient_credits",
        error: "All candidate Apify accounts ran out of credits.",
      },
    };
  } finally {
    activeJobsById.delete(jobId);
    if (activeJobsBySignature.get(signature) === jobId) {
      activeJobsBySignature.delete(signature);
    }
  }
}

export async function startAsyncScrape(
  body: Partial<ScrapeRequestBody>,
  userId: string,
  options?: ScrapeEngineOptions
): Promise<{ status: number; done: boolean; body: ScrapeResponseBody }> {
  const fetchFn = options?.fetchImpl ?? fetch;

  const searchQuery =
    typeof body.searchQuery === "string" ? body.searchQuery.trim() : "";
  if (!searchQuery) {
    return {
      status: 400,
      done: true,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        error: "searchQuery is required.",
        errorCategory: "invalid_input",
      },
    };
  }

  const parsedMax = Number(body.maxResults);
  const maxResults = Number.isFinite(parsedMax)
    ? Math.min(Math.max(Math.trunc(parsedMax), 1), 500)
    : 20;

  const estimatedCostUsd = estimateScrapeCostUsd(maxResults);
  const spendingLimitUsd =
    typeof body.maxCostUsd === "number" && Number.isFinite(body.maxCostUsd) && body.maxCostUsd > 0
      ? body.maxCostUsd
      : DEFAULT_SPENDING_LIMIT_USD;

  if (estimatedCostUsd > spendingLimitUsd) {
    return {
      status: 400,
      done: true,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        estimatedCostUsd,
        errorCategory: "spending_limit_exceeded",
        error: `Estimated cost ($${estimatedCostUsd.toFixed(2)}) exceeds your configured spending limit ($${spendingLimitUsd.toFixed(2)}).`,
      },
    };
  }

  const filters: ScrapeLeadFilters = {
    websiteFilter: body.websiteFilter,
    minStars: body.minStars,
    minReviews: body.minReviews,
  };
  const signature = buildScrapeSignature(userId, searchQuery, maxResults, filters);
  const jobId = typeof body.jobId === "string" && body.jobId.trim() ? body.jobId.trim() : randomUUID();

  const existingSigJobId = activeJobsBySignature.get(signature);
  if (existingSigJobId) {
    const existingJob = activeJobsById.get(existingSigJobId);
    const isStale =
      !existingJob ||
      existingJob.cancelled ||
      Date.now() - existingJob.startedAtMs > STALE_LOCK_MS;
    if (isStale) {
      activeJobsBySignature.delete(signature);
      if (existingJob) activeJobsById.delete(existingSigJobId);
    }
  }
  if (activeJobsBySignature.has(signature) || activeJobsById.has(jobId)) {
    return {
      status: 409,
      done: true,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        jobId: activeJobsBySignature.get(signature) ?? jobId,
        errorCategory: "duplicate_active_job",
        error: "An identical scrape job is already running. Please wait for it to finish or cancel it first.",
      },
    };
  }

  if (!body.forceFresh) {
    const cached = completedCache.get(signature);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        status: 200,
        done: true,
        body: {
          ...cached.response,
          jobId,
          reusedCachedResult: true,
          estimatedCostUsd: 0,
          actualUsageUsd: 0,
          warning: "Reused recent cached scrape results (no Apify credits spent). Enable Fresh to re-crawl.",
        },
      };
    }
  }

  if (!options?.skipRateLimit) {
    const now = Date.now();
    const recent = (userRateTimestamps.get(userId) ?? []).filter(
      (ts) => now - ts < RATE_LIMIT_WINDOW_MS
    );
    if (recent.length >= RATE_LIMIT_MAX_STARTS) {
      return {
        status: 429,
        done: true,
        body: {
          leads: [],
          totalRaw: 0,
          filteredOut: 0,
          errorCategory: "rate_limited",
          error: "Too many scrape requests in a short window. Please wait a minute before starting another crawl.",
        },
      };
    }
    recent.push(now);
    userRateTimestamps.set(userId, recent);
  }

  const candidateEntries = resolveCandidateEntries(body.customApiTokens, options?.envTokens);
  if (candidateEntries.length === 0) {
    return {
      status: 500,
      done: true,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        errorCategory: "invalid_auth",
        error: "No valid Apify API keys found. Add APIFY_KEYS in .env.local or add a key via Key Pool.",
      },
    };
  }

  const { keys: verifiedPool, deduplicatedTokens } = await verifyTokenPool(candidateEntries, {
    fetchImpl: fetchFn,
    forceRefresh: options?.forceVerifyRefresh,
  });

  const runnableIndices: number[] = [];
  for (let i = 0; i < verifiedPool.length; i++) {
    const k = verifiedPool[i];
    if (k.duplicateOf) continue;
    if (k.status === "exhausted" || k.status === "invalid_token") continue;
    runnableIndices.push(i);
  }

  if (runnableIndices.length === 0) {
    const allInvalid = verifiedPool.every((k) => k.status === "invalid_token");
    const summaryText = verifiedPool
      .map((k) => `${k.maskedToken}: ${k.status}${k.remainingUsd != null ? ` ($${k.remainingUsd.toFixed(2)} left)` : ""}`)
      .join("; ");
    return {
      status: allInvalid ? 401 : 402,
      done: true,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        totalKeysConfigured: deduplicatedTokens.length,
        errorCategory: allInvalid ? "invalid_auth" : "insufficient_credits",
        error: allInvalid
          ? `All configured Apify tokens are invalid (${summaryText}).`
          : `All configured Apify accounts have $0.00 remaining credits (${summaryText}).`,
      },
    };
  }

  const rawTokensList = candidateEntries.map((e) => e.token);
  const requestPayload = buildActorPayload(searchQuery, maxResults, filters);

  let keyRotated = false;
  for (let pos = 0; pos < runnableIndices.length; pos++) {
    const poolIndex = runnableIndices[pos];
    const currentToken = candidateEntries[poolIndex].token;
    const masked = maskToken(currentToken);

    let startRes: Response;
    try {
      startRes = await startActorWithFallback(currentToken, requestPayload, fetchFn);
    } catch (err) {
      const classified = classifyApifyError({
        isTimeout: err instanceof Error && err.name === "TimeoutError",
        isNetworkError: true,
      });
      return {
        status: classified.httpStatus,
        done: true,
        body: {
          leads: [],
          totalRaw: 0,
          filteredOut: 0,
          jobId,
          errorCategory: classified.category,
          error: redactTokens(classified.message, rawTokensList),
        },
      };
    }

    if (!startRes.ok) {
      const errText = await startRes.text().catch(() => "");
      const classified = classifyApifyError({ status: startRes.status, errorText: errText });
      if (classified.shouldRotateToHealthyAccount && pos < runnableIndices.length - 1) {
        keyRotated = true;
        continue;
      }
      return {
        status: classified.httpStatus,
        done: true,
        body: {
          leads: [],
          totalRaw: 0,
          filteredOut: 0,
          jobId,
          activeKeyIndex: poolIndex,
          activeKeyMasked: masked,
          totalKeysConfigured: deduplicatedTokens.length,
          errorCategory: classified.category,
          error: redactTokens(`Apify error on Key #${poolIndex + 1} (${masked}): ${classified.message}`, rawTokensList),
        },
      };
    }

    let startJson: { data?: { id?: string; defaultDatasetId?: string } };
    try {
      startJson = (await startRes.json()) as typeof startJson;
    } catch {
      return {
        status: 502,
        done: true,
        body: {
          leads: [],
          totalRaw: 0,
          filteredOut: 0,
          jobId,
          errorCategory: "invalid_response",
          error: "Apify returned invalid JSON when starting actor.",
        },
      };
    }

    const runId = startJson.data?.id;
    const datasetId = startJson.data?.defaultDatasetId;
    if (!runId || !datasetId) {
      return {
        status: 502,
        done: true,
        body: {
          leads: [],
          totalRaw: 0,
          filteredOut: 0,
          jobId,
          errorCategory: "invalid_response",
          error: "Apify did not return a run ID and dataset ID.",
        },
      };
    }

    activeJobsById.set(jobId, {
      jobId,
      userId,
      signature,
      runId,
      datasetId,
      token: currentToken,
      status: "RUNNING",
      phase: "polling_actor",
      startedAt: new Date().toISOString(),
      startedAtMs: Date.now(),
      cancelled: false,
    });
    activeJobsBySignature.set(signature, jobId);

    return {
      status: 202,
      done: false,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        jobId,
        runId,
        datasetId,
        estimatedCostUsd,
        activeKeyIndex: poolIndex,
        activeKeyMasked: masked,
        totalKeysConfigured: deduplicatedTokens.length,
        keyRotated,
        rotationMessage: keyRotated
          ? `Auto-switched to healthy Key #${poolIndex + 1} (${masked}) after credit exhaustion.`
          : undefined,
      },
    };
  }

  return {
    status: 402,
    done: true,
    body: {
      leads: [],
      totalRaw: 0,
      filteredOut: 0,
      jobId,
      errorCategory: "insufficient_credits",
      error: "All candidate Apify accounts ran out of credits.",
    },
  };
}

export async function pollAsyncScrape(
  params: {
    jobId: string;
    runId: string;
    datasetId: string;
    activeKeyIndex: number;
    offset?: number;
    limit?: number;
    searchQuery?: string;
    maxResults?: number;
    customApiTokens?: string[];
    envTokens?: string[];
    websiteFilter?: ScrapeWebsiteFilter;
    minStars?: ScrapeMinStars;
    minReviews?: number;
  },
  userId: string,
  fetchFn: FetchLike = fetch
): Promise<{ status: number; done: boolean; runStatus?: string; body: ScrapeResponseBody }> {
  const offset = typeof params.offset === "number" && params.offset >= 0 ? Math.trunc(params.offset) : 0;
  const limit = typeof params.limit === "number" && params.limit > 0 ? Math.trunc(params.limit) : undefined;
  const filters: ScrapeLeadFilters = {
    websiteFilter: params.websiteFilter,
    minStars: params.minStars,
    minReviews: params.minReviews,
  };
  const candidateEntries = resolveCandidateEntries(params.customApiTokens, params.envTokens);
  const entry = candidateEntries[params.activeKeyIndex] ?? activeJobsById.get(params.jobId);
  const token =
    entry && "token" in entry && typeof entry.token === "string"
      ? entry.token
      : null;

  if (!token) {
    return {
      status: 401,
      done: true,
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        jobId: params.jobId,
        errorCategory: "invalid_auth",
        error: "Unable to resolve Apify token for this run.",
      },
    };
  }

  const masked = maskToken(token);
  const rawTokensList = candidateEntries.map((e) => e.token);
  const clearLock = () => {
    const existing = activeJobsById.get(params.jobId);
    if (existing) {
      activeJobsById.delete(params.jobId);
      if (activeJobsBySignature.get(existing.signature) === params.jobId) {
        activeJobsBySignature.delete(existing.signature);
      }
    }
  };

  let runRes: Response;
  try {
    runRes = await fetchFn(
      `https://api.apify.com/v2/actor-runs/${encodeURIComponent(params.runId)}?token=${encodeURIComponent(token)}`,
      { cache: "no-store", signal: AbortSignal.timeout(8000) }
    );
  } catch {
    return {
      status: 202,
      done: false,
      runStatus: "RUNNING",
      body: {
        leads: [],
        totalRaw: 0,
        filteredOut: 0,
        jobId: params.jobId,
        runId: params.runId,
        datasetId: params.datasetId,
      },
    };
  }

  const runJson = (await runRes.json().catch(() => ({}))) as {
    data?: { status?: string; statusMessage?: string; usageTotalUsd?: number };
  };
  const runStatus = runJson.data?.status ?? "RUNNING";
  const statusMessage = runJson.data?.statusMessage ?? "";
  const actualUsageUsd =
    typeof runJson.data?.usageTotalUsd === "number" ? runJson.data.usageTotalUsd : null;

  if (runStatus === "RUNNING" || runStatus === "READY") {
    const partialBatch = await fetchDatasetItems(params.datasetId, token, fetchFn, offset, limit);
    const normalized = partialBatch.ok
      ? normalizeDatasetItems(partialBatch.items, filters)
      : { leads: [], totalRaw: 0, filteredOut: 0 };
    return {
      status: 202,
      done: false,
      runStatus,
      body: {
        ...normalized,
        nextOffset: offset + partialBatch.items.length,
        jobId: params.jobId,
        runId: params.runId,
        datasetId: params.datasetId,
        activeKeyIndex: params.activeKeyIndex,
        activeKeyMasked: masked,
      },
    };
  }

  clearLock();

  if (runStatus === "SUCCEEDED") {
    // Omit limit on terminal fetch so all remaining items past 100 are drained cleanly
    const datasetRes = await fetchDatasetItems(params.datasetId, token, fetchFn, offset);
    if (!datasetRes.ok && datasetRes.invalidJson) {
      return {
        status: 502,
        done: true,
        runStatus,
        body: {
          leads: [],
          totalRaw: 0,
          filteredOut: 0,
          nextOffset: offset,
          jobId: params.jobId,
          runId: params.runId,
          datasetId: params.datasetId,
          actualUsageUsd,
          errorCategory: "invalid_response",
          error: "Apify returned an invalid JSON dataset.",
        },
      };
    }

    const normalized = normalizeDatasetItems(datasetRes.items, filters);
    const nextOffset = offset + datasetRes.items.length;
    const successBody: ScrapeResponseBody = {
      ...normalized,
      nextOffset,
      jobId: params.jobId,
      runId: params.runId,
      datasetId: params.datasetId,
      actualUsageUsd,
      activeKeyIndex: params.activeKeyIndex,
      activeKeyMasked: masked,
      ...(normalized.leads.length === 0 && offset === 0
        ? {
            errorCategory: "empty_results" as const,
            warning: "Scrape succeeded with 0 leads matching your phone and quality filters.",
          }
        : {}),
    };

    if (params.searchQuery && params.maxResults && offset === 0) {
      const sig = buildScrapeSignature(userId, params.searchQuery.trim(), params.maxResults, filters);
      completedCache.set(sig, {
        response: successBody,
        expiresAt: Date.now() + COMPLETED_CACHE_TTL_MS,
      });
    }

    return { status: 200, done: true, runStatus, body: successBody };
  }

  // FAILED / ABORTED / TIMED-OUT -> drain all remaining partial dataset items
  const partialFetch = await fetchDatasetItems(params.datasetId, token, fetchFn, offset);
  const normalized = normalizeDatasetItems(partialFetch.items, filters);
  const classified = classifyApifyError({
    status: 400,
    errorText: `Actor run did not succeed (run ID: ${params.runId}, status: ${runStatus}).`,
    statusMessage,
  });

  if (normalized.leads.length > 0) {
    return {
      status: 200,
      done: true,
      runStatus,
      body: {
        ...normalized,
        jobId: params.jobId,
        runId: params.runId,
        datasetId: params.datasetId,
        partial: true,
        actualUsageUsd,
        activeKeyIndex: params.activeKeyIndex,
        activeKeyMasked: masked,
        errorCategory: classified.category,
        warning: `Apify run ended with ${runStatus}${statusMessage ? ` (${statusMessage})` : ""}, but ${normalized.leads.length} partial leads were recovered.`,
      },
    };
  }

  return {
    status: classified.httpStatus,
    done: true,
    runStatus,
    body: {
      leads: [],
      totalRaw: 0,
      filteredOut: 0,
      jobId: params.jobId,
      runId: params.runId,
      datasetId: params.datasetId,
      actualUsageUsd,
      activeKeyIndex: params.activeKeyIndex,
      activeKeyMasked: masked,
      errorCategory: classified.category,
      error: redactTokens(`Apify error on Key #${params.activeKeyIndex + 1} (${masked}): ${classified.message}`, rawTokensList),
    },
  };
}
