import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  clearApifyKeyCache,
  splitScrapeChunks,
  verifyApifyToken,
  verifyTokenPool,
} from "../lib/apify";
import {
  applyCallOutcomeToLead,
  filterLeadsByChannel,
  getCallOutcome,
  isCallLead,
  isWhatsAppLead,
  markLeadAsCall,
  stripInternalLeadMarkers,
} from "../lib/crm";
import {
  buildActorPayload,
  cancelScrapeJob,
  executeTrackedScrape,
  hasRealWebsite,
  normalizeDatasetItems,
  pollAsyncScrape,
  resetScrapeEngineStateForTests,
  startAsyncScrape,
} from "../lib/scrape-engine";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makePlace(idx: number) {
  return {
    placeId: `place-${idx}`,
    title: `Cafe ${idx}`,
    phone: `+91 98765 4321${idx}`,
    phoneUnformatted: `91987654321${idx}`,
    totalScore: 4.7,
    reviewsCount: 42 + idx,
  };
}

beforeEach(() => {
  clearApifyKeyCache();
  resetScrapeEngineStateForTests();
});

test("1. Valid account with available credits + low_balance vs exhausted distinction", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({
        data: {
          limits: { maxMonthlyUsageUsd: 5 },
          current: { monthlyUsageUsd: 1.25 },
          monthlyUsageCycle: {
            startAt: "2026-12-01T00:00:00.000Z",
            endAt: "2026-12-31T23:59:59.999Z",
          },
        },
      });
    }
    return jsonResponse({
      data: { id: "acc-1", username: "valid_user", plan: { id: "FREE", maxMonthlyUsageUsd: 5 } },
    });
  };

  const res = await verifyApifyToken("apify_api_valid_token_1234567890", {
    fetchImpl: mockFetch,
    forceRefresh: true,
  });
  assert.equal(res.status, "active");
  assert.equal(res.remainingUsd, 3.75);
  assert.equal(res.monthlyUsageUsd, 1.25);
  assert.equal(res.accountId, "acc-1");
  assert.equal(res.maskedToken.includes("1234567890"), false);

  // Positive low balance ($0.25) must be low_balance, NEVER exhausted
  const lowFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({
        data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 4.75 } },
      });
    }
    return jsonResponse({ data: { id: "acc-low", username: "low_user", plan: { id: "FREE" } } });
  };
  const lowRes = await verifyApifyToken("apify_api_low_token_1234567890", {
    fetchImpl: lowFetch,
    forceRefresh: true,
  });
  assert.equal(lowRes.status, "low_balance");
  assert.equal(lowRes.remainingUsd, 0.25);
});

test("2. Exhausted account & same-account deduplication", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({
        data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 5 } },
      });
    }
    return jsonResponse({ data: { id: "acc-same", username: "user_same", plan: { id: "FREE" } } });
  };

  const pool = await verifyTokenPool(
    [
      { token: "apify_api_token_one_abcdefghij", source: "env" },
      { token: "apify_api_token_two_abcdefghij", source: "custom" },
    ],
    { fetchImpl: mockFetch, forceRefresh: true }
  );
  assert.equal(pool.keys[0].status, "exhausted");
  assert.equal(pool.keys[0].remainingUsd, 0);
  assert.equal(pool.deduplicatedTokens.length, 1);
  assert.ok(pool.keys[1].duplicateOf);
});

test("3. Invalid token", async () => {
  const mockFetch: typeof fetch = async () => new Response("Unauthorized", { status: 401 });
  const res = await verifyApifyToken("apify_api_bad_token_1234567890", {
    fetchImpl: mockFetch,
    forceRefresh: true,
  });
  assert.equal(res.status, "invalid_token");
  assert.equal(res.remainingUsd, null);
});

test("4. Unverified account balance never displays 0", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return new Response("Service Unavailable", { status: 503 });
    }
    return jsonResponse({
      data: { id: "acc-unv", username: "unverified_user", plan: { id: "FREE", maxMonthlyUsageUsd: 5 } },
    });
  };
  const res = await verifyApifyToken("apify_api_unv_token_1234567890", {
    fetchImpl: mockFetch,
    forceRefresh: true,
  });
  assert.equal(res.status, "unverified");
  assert.equal(res.remainingUsd, null);
  assert.notEqual(res.remainingUsd, 0);
});

test("5. Rate limiting does NOT rotate across accounts", async () => {
  let runStartCalls = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: url.includes("one") ? "a1" : "a2", plan: { id: "FREE" } } });
    }
    if (url.includes("/runs")) {
      runStartCalls++;
      return jsonResponse({ error: { message: "rate-limit-exceeded" } }, 429);
    }
    return jsonResponse({});
  };

  const out = await executeTrackedScrape(
    { searchQuery: "Cafes in Shimla", maxResults: 10 },
    "user-1",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_one_123456789012", "apify_api_two_123456789012"],
      pollIntervalMs: 0,
    }
  );
  assert.equal(out.status, 429);
  assert.equal(out.body.errorCategory, "rate_limited");
  assert.equal(runStartCalls, 1);
});

test("6. Actor failure without partial items does NOT rotate or return 402", async () => {
  let runStartCalls = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: url.includes("one") ? "a1" : "a2", plan: { id: "FREE" } } });
    }
    if (url.includes("/v2/actors/")) {
      runStartCalls++;
      return jsonResponse({ data: { id: "run-fail", defaultDatasetId: "ds-fail" } });
    }
    if (url.includes("/v2/actor-runs/run-fail")) {
      return jsonResponse({ data: { status: "FAILED", statusMessage: "Actor crashed" } });
    }
    if (url.includes("/v2/datasets/ds-fail/items")) {
      return jsonResponse([]);
    }
    return jsonResponse({});
  };

  const out = await executeTrackedScrape(
    { searchQuery: "Salons in Chandigarh", maxResults: 10 },
    "user-2",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_one_123456789012", "apify_api_two_123456789012"],
      pollIntervalMs: 0,
    }
  );
  assert.equal(out.status, 502);
  assert.equal(out.body.errorCategory, "actor_failed");
  assert.equal(runStartCalls, 1);
});

test("7. Partial dataset recovery on FAILED run", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: "a-part", plan: { id: "FREE" } } });
    }
    if (url.includes("/v2/actors/")) {
      return jsonResponse({ data: { id: "run-part", defaultDatasetId: "ds-part" } });
    }
    if (url.includes("/v2/actor-runs/run-part")) {
      return jsonResponse({ data: { status: "FAILED", statusMessage: "Memory limit", usageTotalUsd: 0.04 } });
    }
    if (url.includes("/v2/datasets/ds-part/items")) {
      return jsonResponse([makePlace(1), makePlace(2)]);
    }
    return jsonResponse({});
  };

  const out = await executeTrackedScrape(
    { searchQuery: "Bakery in Solan", maxResults: 10 },
    "user-3",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_part_123456789012"],
      pollIntervalMs: 0,
    }
  );
  assert.equal(out.status, 200);
  assert.equal(out.body.partial, true);
  assert.equal(out.body.leads.length, 2);
  assert.equal(out.body.actualUsageUsd, 0.04);
});

test("8. Network timeout aborts remote run and recovers partial items", async () => {
  let abortedRemote = false;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: "a-to", plan: { id: "FREE" } } });
    }
    if (url.includes("/v2/actors/")) {
      return jsonResponse({ data: { id: "run-to", defaultDatasetId: "ds-to" } });
    }
    if (url.includes("/v2/actor-runs/run-to/abort")) {
      abortedRemote = true;
      return jsonResponse({ data: { status: "ABORTING" } });
    }
    if (url.includes("/v2/actor-runs/run-to")) {
      await new Promise((r) => setTimeout(r, 25));
      return jsonResponse({ data: { status: "RUNNING" } });
    }
    if (url.includes("/v2/datasets/ds-to/items")) {
      return jsonResponse([]);
    }
    return jsonResponse({});
  };

  const out = await executeTrackedScrape(
    { searchQuery: "Gym in Mohali", maxResults: 10 },
    "user-4",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_to_1234567890123"],
      pollIntervalMs: 20,
      maxWaitMs: 5,
    }
  );
  assert.equal(out.status, 504);
  assert.equal(out.body.errorCategory, "timeout");
  assert.equal(abortedRemote, true);
});

test("9. Invalid JSON dataset returns invalid_response", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: "a-json", plan: { id: "FREE" } } });
    }
    if (url.includes("/v2/actors/")) {
      return jsonResponse({ data: { id: "run-json", defaultDatasetId: "ds-json" } });
    }
    if (url.includes("/v2/actor-runs/run-json")) {
      return jsonResponse({ data: { status: "SUCCEEDED" } });
    }
    if (url.includes("/v2/datasets/ds-json/items")) {
      return new Response("{not-json", { status: 200 });
    }
    return jsonResponse({});
  };

  const out = await executeTrackedScrape(
    { searchQuery: "Clinic in Kullu", maxResults: 10 },
    "user-5",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_json_123456789012"],
      pollIntervalMs: 0,
    }
  );
  assert.equal(out.status, 502);
  assert.equal(out.body.errorCategory, "invalid_response");
});

test("10. Empty successful dataset returns 200 with empty_results warning", async () => {
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: "a-emp", plan: { id: "FREE" } } });
    }
    if (url.includes("/v2/actors/")) {
      return jsonResponse({ data: { id: "run-emp", defaultDatasetId: "ds-emp" } });
    }
    if (url.includes("/v2/actor-runs/run-emp")) {
      return jsonResponse({ data: { status: "SUCCEEDED", usageTotalUsd: 0.01 } });
    }
    if (url.includes("/v2/datasets/ds-emp/items")) {
      return jsonResponse([]);
    }
    return jsonResponse({});
  };

  const out = await executeTrackedScrape(
    { searchQuery: "Empty Query", maxResults: 10 },
    "user-6",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_emp_123456789012"],
      pollIntervalMs: 0,
    }
  );
  assert.equal(out.status, 200);
  assert.equal(out.body.leads.length, 0);
  assert.equal(out.body.errorCategory, "empty_results");
});

test("11. Duplicate active request prevention & concurrent different queries", async () => {
  let pollCount = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: "a-dup", plan: { id: "FREE" } } });
    }
    if (url.includes("/v2/actors/")) {
      return jsonResponse({ data: { id: "run-dup", defaultDatasetId: "ds-dup" } });
    }
    if (url.includes("/v2/actor-runs/run-dup")) {
      pollCount++;
      if (pollCount < 2) {
        await new Promise((r) => setTimeout(r, 30));
        return jsonResponse({ data: { status: "RUNNING" } });
      }
      return jsonResponse({ data: { status: "SUCCEEDED", usageTotalUsd: 0.02 } });
    }
    if (url.includes("/v2/datasets/ds-dup/items")) {
      return jsonResponse([makePlace(1)]);
    }
    return jsonResponse({});
  };

  const firstPromise = executeTrackedScrape(
    { searchQuery: "Hotels in Manali", maxResults: 10 },
    "user-7",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_dup_123456789012"],
      pollIntervalMs: 15,
    }
  );
  await new Promise((r) => setTimeout(r, 5));

  // Identical concurrent request must be blocked with 409
  const dupOut = await executeTrackedScrape(
    { searchQuery: "Hotels in Manali", maxResults: 10 },
    "user-7",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_dup_123456789012"],
      pollIntervalMs: 15,
    }
  );
  assert.equal(dupOut.status, 409);
  assert.equal(dupOut.body.errorCategory, "duplicate_active_job");

  // Different query concurrently is allowed
  const otherOut = await executeTrackedScrape(
    { searchQuery: "Spas in Manali", maxResults: 10 },
    "user-7",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_dup_123456789012"],
      pollIntervalMs: 0,
    }
  );
  const firstOut = await firstPromise;
  assert.equal(otherOut.status, 200);
  assert.equal(firstOut.status, 200);
});

test("12. Cancellation aborts remote Apify run", async () => {
  let aborted = false;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: "a-can", plan: { id: "FREE" } } });
    }
    if (url.includes("/v2/actors/")) {
      return jsonResponse({ data: { id: "run-can", defaultDatasetId: "ds-can" } });
    }
    if (url.includes("/v2/actor-runs/run-can/abort")) {
      aborted = true;
      return jsonResponse({ data: { status: "ABORTING" } });
    }
    if (url.includes("/v2/actor-runs/run-can")) {
      return jsonResponse({ data: { status: "RUNNING" } });
    }
    if (url.includes("/v2/datasets/ds-can/items")) {
      return jsonResponse([]);
    }
    return jsonResponse({});
  };

  const jobPromise = executeTrackedScrape(
    { searchQuery: "Retail in Mandi", maxResults: 10, jobId: "job-cancel-1" },
    "user-8",
    {
      fetchImpl: mockFetch,
      envTokens: ["apify_api_can_123456789012"],
      pollIntervalMs: 25,
    }
  );
  await new Promise((r) => setTimeout(r, 10));
  const cancelRes = await cancelScrapeJob("job-cancel-1", "user-8", mockFetch);
  assert.equal(cancelRes.found, true);
  assert.equal(cancelRes.abortedRemote, true);

  const jobOut = await jobPromise;
  assert.equal(aborted, true);
  assert.equal(jobOut.body.errorCategory, "cancelled");
});

test("13. Fast actor payload disables heavy extras & startAsyncScrape requests 2048MB memory", async () => {
  const payload = buildActorPayload("Cafes in Shimla", 100);
  assert.equal(payload.maxImages, 0);
  assert.equal(payload.maxReviews, 0);
  assert.equal(payload.skipClosedPlaces, true);
  assert.equal(payload.includeWebResults, false);

  let capturedRunUrl = "";
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/users/me/limits")) {
      return jsonResponse({ data: { limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 } } });
    }
    if (url.includes("/v2/users/me")) {
      return jsonResponse({ data: { id: "a-fast", plan: { id: "FREE" } } });
    }
    if (url.includes("/v2/actors/")) {
      capturedRunUrl = url;
      return jsonResponse({ data: { id: "run-fast", defaultDatasetId: "ds-fast" } });
    }
    return jsonResponse({});
  };

  const started = await startAsyncScrape(
    { searchQuery: "Cafes in Shimla", maxResults: 100, jobId: "job-fast-1" },
    "user-9",
    { fetchImpl: mockFetch, envTokens: ["apify_api_fast_12345678901"] }
  );
  assert.equal(started.status, 202);
  assert.equal(started.done, false);
  assert.ok(capturedRunUrl.includes("memory=2048"));
});

test("14. Incremental offset/limit polling streams leads while RUNNING and finishes cleanly", async () => {
  let runStatusCalls = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("/v2/actor-runs/run-inc")) {
      runStatusCalls++;
      return jsonResponse({
        data: {
          status: runStatusCalls === 1 ? "RUNNING" : "SUCCEEDED",
          usageTotalUsd: 0.03,
        },
      });
    }
    if (url.includes("/v2/datasets/ds-inc/items")) {
      if (url.includes("offset=0")) {
        return jsonResponse([makePlace(1), makePlace(2)]);
      }
      if (url.includes("offset=2")) {
        return jsonResponse([makePlace(3)]);
      }
      return jsonResponse([]);
    }
    return jsonResponse({});
  };

  const firstPoll = await pollAsyncScrape(
    {
      jobId: "job-inc-1",
      runId: "run-inc",
      datasetId: "ds-inc",
      activeKeyIndex: 0,
      offset: 0,
      limit: 100,
      envTokens: ["apify_api_inc_123456789012"],
    },
    "user-10",
    mockFetch
  );
  assert.equal(firstPoll.done, false);
  assert.equal(firstPoll.body.leads.length, 2);
  assert.equal(firstPoll.body.nextOffset, 2);

  const secondPoll = await pollAsyncScrape(
    {
      jobId: "job-inc-1",
      runId: "run-inc",
      datasetId: "ds-inc",
      activeKeyIndex: 0,
      offset: firstPoll.body.nextOffset,
      limit: 100,
      envTokens: ["apify_api_inc_123456789012"],
    },
    "user-10",
    mockFetch
  );
  assert.equal(secondPoll.done, true);
  assert.equal(secondPoll.body.leads.length, 1);
  assert.equal(secondPoll.body.nextOffset, 3);
});

test("15. Large lead counts split cleanly into <=100 chunks", () => {
  assert.deepEqual(splitScrapeChunks(250, 100), [100, 100, 50]);
  assert.deepEqual(splitScrapeChunks(100, 100), [100]);
  assert.deepEqual(splitScrapeChunks(25, 100), [25]);
});

test("16. Website, min rating, min review filters, social-link detection, and 2x over-fetch", () => {
  const payload = buildActorPayload("Cafes in Jaipur", 50, {
    websiteFilter: "withoutWebsite",
    minStars: "four",
    minReviews: 20,
  });
  assert.equal(payload.website, "withoutWebsite");
  assert.equal(payload.placeMinimumStars, "four");
  assert.equal(payload.maxCrawledPlaces, 100);
  assert.equal(payload.maxCrawledPlacesPerSearch, 100);

  const defaultPayload = buildActorPayload("Cafes in Jaipur", 50, {
    websiteFilter: "allPlaces",
    minStars: "any",
  });
  assert.equal("website" in defaultPayload, false);
  assert.equal("placeMinimumStars" in defaultPayload, false);
  assert.equal(defaultPayload.maxCrawledPlaces, 50);

  assert.equal(hasRealWebsite("https://instagram.com/mycafe"), false);
  assert.equal(hasRealWebsite("https://wa.me/919876543210"), false);
  assert.equal(hasRealWebsite("https://www.mycafe.in"), true);

  const normalized = normalizeDatasetItems(
    [
      { ...makePlace(1), website: "https://example.com", totalScore: 4.8, reviewsCount: 50 },
      { ...makePlace(2), website: "", totalScore: 3.5, reviewsCount: 50 },
      { ...makePlace(3), website: "", totalScore: 4.6, reviewsCount: 8 },
      { ...makePlace(4), website: "", totalScore: 4.7, reviewsCount: 35 },
      { ...makePlace(5), website: "https://instagram.com/cafe5", totalScore: 4.9, reviewsCount: 40 },
    ],
    { websiteFilter: "withoutWebsite", minStars: "four", minReviews: 20 }
  );
  assert.equal(normalized.leads.length, 2);
  assert.equal(normalized.leads[0].title, "Cafe 4");
  assert.equal(normalized.leads[1].title, "Cafe 5");
  assert.equal(normalized.totalRaw, 5);
  assert.equal(normalized.filteredOut, 3);
});

test("17. WhatsApp QR and Cold Calling leads remain strictly isolated", () => {
  const waLead = {
    id: "wa-1",
    business_name: "Cafe One",
    city: "Jaipur",
    niche: "Cafés & Restaurants",
    contact: "919876543210",
    msg_sent: false,
    replied: false,
    demo_sent: false,
    details_received: false,
    in_progress: false,
    delivered: false,
    notes: "★ 4.8 (120 reviews)",
    msg_sent_at: "",
    last_updated: "2027-01-01T00:00:00.000Z",
  };
  const callLead = markLeadAsCall({
    ...waLead,
    id: "call-1",
    business_name: "Hardware Two",
  });
  const updatedCall = applyCallOutcomeToLead(callLead, "callback", true);

  assert.equal(isWhatsAppLead(waLead), true);
  assert.equal(isCallLead(callLead), true);
  assert.equal(getCallOutcome(updatedCall), "callback");
  assert.equal(updatedCall.msg_sent, true);
  assert.equal(updatedCall.replied, true);
  assert.equal(stripInternalLeadMarkers(updatedCall.notes), "★ 4.8 (120 reviews)");

  const mixed = [waLead, updatedCall];
  assert.deepEqual(filterLeadsByChannel(mixed, "whatsapp").map((l) => l.id), ["wa-1"]);
  assert.deepEqual(filterLeadsByChannel(mixed, "call").map((l) => l.id), ["call-1"]);
});
