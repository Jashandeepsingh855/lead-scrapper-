"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Check,
  Compass,
  Copy,
  Download,
  History,
  Home,
  Key,
  Layers,
  LogOut,
  Menu,
  PhoneCall,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import type {
  ScrapedLead,
  ScrapeMinStars,
  ScrapeResponseBody,
  ScrapeWebsiteFilter,
  VcfPlatform,
} from "@/lib/types";
import type { CallOutcome, CRMLead } from "@/lib/crm-types";
import {
  applyCallOutcomeToLead,
  crmToScrapedLead,
  deriveScrapeBatches,
  filterLeadsByChannel,
  formatReviewCount,
  getCallOutcome,
  isCallLead,
  markLeadAsCall,
  scrapedToCRM,
  stripInternalLeadMarkers,
} from "@/lib/crm";
import {
  deduplicateScrapedLeads,
  getNicheMeta,
  NICHE_CATEGORIES,
  type NicheFilter,
} from "@/lib/offers";
import {
  estimateScrapeCostUsd,
  hasRealWebsite,
  MIN_STARS_NUMERIC,
  splitScrapeChunks,
  type ApifyKeySummary,
} from "@/lib/apify";
import {
  downloadVcf,
} from "@/lib/vcf";
import {
  deleteLeadsFromSupabase,
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  signOutUser,
  subscribeAuthChanges,
  upsertLeadsToSupabase,
  upsertSingleLeadToSupabase,
  type SupabaseAuthUser,
} from "@/lib/supabase";
import { readStorageJson, STORAGE_KEYS, writeStorageJson } from "@/lib/storage";

const KeyPoolModal = dynamic(
  () => import("@/components/DashboardModals").then((m) => m.KeyPoolModal),
  { ssr: false }
);

const PRESET_LIMITS = [15, 25, 50, 100];

const OUTCOME_OPTIONS: Array<{ id: Exclude<CallOutcome, "none">; label: string; activeClass: string }> = [
  { id: "interested", label: "Interested", activeClass: "bg-[#14532D] text-white" },
  { id: "callback", label: "Callback", activeClass: "bg-[#78350F] text-white" },
  { id: "no_answer", label: "No Answer", activeClass: "bg-[#1D1E22] text-white" },
  { id: "busy", label: "Busy", activeClass: "bg-slate-700 text-white" },
  { id: "not_interested", label: "Not Interested", activeClass: "bg-rose-700 text-white" },
];

function isLandlineNumber(phone: string): boolean {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("91") && digits.length === 12 ? digits.slice(2) : digits;
  return local.startsWith("0") || (local.length === 10 && !/^[6-9]/.test(local));
}

function formatCallTime(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export default function CallLeadsClient({
  initialUser,
}: {
  initialUser: { id: string; email?: string; fullName?: string };
}) {
  const router = useRouter();
  const [authUser, setAuthUser] = useState<SupabaseAuthUser | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Isolated Call Leads State
  const [callLeads, setCallLeads] = useState<CRMLead[]>(() =>
    readStorageJson<CRMLead[]>(STORAGE_KEYS.callLeads, []).filter(isCallLead)
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncBadge, setSyncBadge] = useState<string | null>(null);
  const [lastUndoLead, setLastUndoLead] = useState<CRMLead | null>(null);

  // Scraper Form State
  const [nichePreset, setNichePreset] = useState<NicheFilter>("all");
  const [queryText, setQueryText] = useState("");
  const [cityInput, setCityInput] = useState("");
  const [maxResultsDraft, setMaxResultsDraft] = useState("20");
  const [maxClampHint, setMaxClampHint] = useState<string | null>(null);
  const [websiteFilter, setWebsiteFilter] = useState<ScrapeWebsiteFilter>("allPlaces");
  const [minStars, setMinStars] = useState<ScrapeMinStars>("any");
  const [minReviews, setMinReviews] = useState<number>(0);
  const [forceFresh, setForceFresh] = useState(false);

  const [isScraping, setIsScraping] = useState(false);
  const [scrapePhase, setScrapePhase] = useState<string | null>(null);
  const [scrapeError, setScrapeError] = useState<string | null>(null);
  const [scrapeNotice, setScrapeNotice] = useState<string | null>(null);
  const [conflictJobId, setConflictJobId] = useState<string | null>(null);
  const scrapeAbortRef = useRef<AbortController | null>(null);
  const activeRunMetaRef = useRef<{
    jobId?: string;
    runId?: string;
    activeKeyIndex?: number;
  } | null>(null);

  // History & List Filters
  const [showAllLeads, setShowAllLeads] = useState(false);
  const [activeBatchKey, setActiveBatchKey] = useState<string | null>(null);
  const [searchFilter, setSearchFilter] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState<"all" | "to_call" | "called" | CallOutcome>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Key Pool Modal
  const [customKeys, setCustomKeys] = useState<string[]>(() =>
    readStorageJson<string[]>(STORAGE_KEYS.apifyKeys, [])
  );
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [keyInputText, setKeyInputText] = useState("");
  const [isValidatingKey, setIsValidatingKey] = useState(false);
  const [keyValidationStatus, setKeyValidationStatus] = useState<string | null>(null);
  const [keySummaries, setKeySummaries] = useState<ApifyKeySummary[]>([]);
  const [isRefreshingKeys, setIsRefreshingKeys] = useState(false);
  const [totalKeysConfigured, setTotalKeysConfigured] = useState(1);

  const flashSync = useCallback((msg: string) => {
    setSyncBadge(msg);
    setTimeout(() => setSyncBadge((prev) => (prev === msg ? null : prev)), 3000);
  }, []);

  // Persist call leads separately from WhatsApp leads
  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.callLeads, callLeads);
  }, [callLeads]);

  const hydrateFromSupabase = useCallback(
    async (showSpinner = false) => {
      if (!isSupabaseConfigured) return;
      if (showSpinner) setIsSyncing(true);
      try {
        const rows = await fetchLeadsFromSupabase({ force: showSpinner });
        if (rows === null) return;
        const onlyCalls = filterLeadsByChannel(rows, "call");
        setCallLeads(onlyCalls);
        writeStorageJson(STORAGE_KEYS.callLeads, onlyCalls);
        if (showSpinner) flashSync("Synced calling list");
      } catch {
        // Keep local cached calling leads on transient errors
      } finally {
        if (showSpinner) setIsSyncing(false);
      }
    },
    [flashSync]
  );

  useEffect(() => {
    const initialKeys = readStorageJson<string[]>(STORAGE_KEYS.apifyKeys, []);
    fetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "audit", customTokens: initialKeys, refresh: false }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { totalConfigured?: number; keys?: ApifyKeySummary[] } | null) => {
        if (data && typeof data.totalConfigured === "number") {
          setTotalKeysConfigured(Math.max(1, data.totalConfigured));
        }
        if (data && Array.isArray(data.keys)) setKeySummaries(data.keys);
      })
      .catch(() => {});

    let active = true;
    Promise.resolve().then(() => {
      if (active) void hydrateFromSupabase(false);
    });
    const unsub = subscribeAuthChanges((_evt, user) => {
      setAuthUser(user);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [hydrateFromSupabase]);

  const batches = useMemo(() => deriveScrapeBatches(callLeads), [callLeads]);
  const activeBatch = useMemo(() => {
    if (showAllLeads || batches.length === 0) return null;
    return batches.find((b) => b.key === activeBatchKey) ?? batches[0];
  }, [showAllLeads, batches, activeBatchKey]);

  const kpis = useMemo(() => {
    const toCall = callLeads.filter((l) => !l.msg_sent).length;
    const called = callLeads.filter((l) => l.msg_sent).length;
    const hot = callLeads.filter((l) => {
      const o = getCallOutcome(l);
      return o === "interested" || o === "callback";
    }).length;
    return { toCall, called, hot };
  }, [callLeads]);

  const visibleLeads = useMemo(() => {
    const batchSet = activeBatch ? new Set(activeBatch.leadIds) : null;
    const q = searchFilter.trim().toLowerCase();

    const rows = callLeads
      .filter((crm) => !batchSet || batchSet.has(crm.id))
      .map((crm) => ({ crm, scraped: crmToScrapedLead(crm), outcome: getCallOutcome(crm) }))
      .filter(({ crm, scraped, outcome }) => {
        if (websiteFilter === "withoutWebsite" && hasRealWebsite(scraped.website)) return false;
        if (websiteFilter === "withWebsite" && !hasRealWebsite(scraped.website)) return false;
        if (minStars !== "any") {
          const threshold = MIN_STARS_NUMERIC[minStars];
          if (typeof scraped.rating !== "number" || scraped.rating < threshold) return false;
        }
        if (minReviews > 0) {
          if (typeof scraped.reviewsCount !== "number" || scraped.reviewsCount < minReviews) {
            return false;
          }
        }
        if (outcomeFilter === "to_call" && crm.msg_sent) return false;
        if (outcomeFilter === "called" && !crm.msg_sent) return false;
        if (
          outcomeFilter !== "all" &&
          outcomeFilter !== "to_call" &&
          outcomeFilter !== "called" &&
          outcome !== outcomeFilter
        ) {
          return false;
        }
        if (!q) return true;
        return (
          crm.business_name.toLowerCase().includes(q) ||
          crm.city.toLowerCase().includes(q) ||
          crm.niche.toLowerCase().includes(q) ||
          scraped.phone.toLowerCase().includes(q)
        );
      });

    // Keep uncalled leads on top so completed calls drop behind the queue
    const uncalled = rows.filter((r) => !r.crm.msg_sent);
    const called = rows.filter((r) => r.crm.msg_sent);
    return [...uncalled, ...called].map((item, idx) => ({ ...item, serialNumber: idx + 1 }));
  }, [callLeads, activeBatch, searchFilter, outcomeFilter, websiteFilter, minStars, minReviews]);

  function commitMaxDraft(raw: string): number {
    const trimmed = raw.trim();
    const parsed = parseInt(trimmed, 10);
    if (!trimmed || Number.isNaN(parsed) || parsed < 1) {
      setMaxResultsDraft("20");
      setMaxClampHint(null);
      return 20;
    }
    if (parsed > 500) {
      setMaxResultsDraft("500");
      setMaxClampHint("Max is 500 — clamped to 500.");
      return 500;
    }
    setMaxResultsDraft(String(parsed));
    setMaxClampHint(null);
    return parsed;
  }

  async function handleRunCallScrape(e: React.FormEvent) {
    e.preventDefault();
    const resolvedMax = commitMaxDraft(maxResultsDraft);
    const rawQuery = queryText.trim();
    const rawCity = cityInput.trim();
    const combinedQuery =
      rawQuery && rawCity && !rawQuery.toLowerCase().includes(rawCity.toLowerCase())
        ? `${rawQuery} in ${rawCity}`
        : rawQuery || rawCity;

    if (!combinedQuery) {
      setScrapeError("Enter a shop category or city to scrape for calling.");
      return;
    }

    const controller = new AbortController();
    scrapeAbortRef.current = controller;
    setIsScraping(true);
    setConflictJobId(null);
    setScrapeError(null);
    setScrapeNotice(null);
    setScrapePhase("Starting Apify actor...");

    try {
      const chunks = splitScrapeChunks(resolvedMax, 100);
      const accumulatedLeads: ScrapedLead[] = [];
      let totalFilteredOut = 0;
      let totalActualUsageUsd = 0;
      let hasUsage = false;
      let lastWarning: string | undefined;

      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        const chunkMax = chunks[cIdx];
        const prefix = chunks.length > 1 ? `Chunk ${cIdx + 1}/${chunks.length} • ` : "";
        setScrapePhase(`${prefix}Starting Apify actor...`);

        const startRes = await fetch("/api/scrape", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            action: "start",
            searchQuery: combinedQuery,
            maxResults: chunkMax,
            customApiTokens: customKeys.length > 0 ? customKeys : undefined,
            forceFresh,
            websiteFilter,
            minStars,
            minReviews: minReviews > 0 ? minReviews : undefined,
          }),
        });
        const startRaw = await startRes.text();
        let data = {} as ScrapeResponseBody & { done?: boolean; runStatus?: string };
        try {
          data = JSON.parse(startRaw) as typeof data;
        } catch {
          throw new Error(`Server returned invalid response (${startRes.status})`);
        }
        if (!startRes.ok) {
          if (startRes.status === 409 && data.jobId) setConflictJobId(data.jobId);
          throw new Error(data.error || `Scraper failed (${startRes.status})`);
        }

        activeRunMetaRef.current = {
          jobId: data.jobId,
          runId: data.runId,
          activeKeyIndex: data.activeKeyIndex,
        };
        if (typeof data.filteredOut === "number") totalFilteredOut += data.filteredOut;
        if (data.leads?.length) accumulatedLeads.push(...data.leads);
        if (data.warning) lastWarning = data.warning;

        let pollCount = 0;
        let offset = data.nextOffset ?? 0;
        while (!data.done) {
          if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
          if (pollCount >= 180) throw new Error("Scrape timed out and remote run was aborted.");
          setScrapePhase(
            `${prefix}Polling Apify (${Math.max(1, Math.round(pollCount * 1.2))}s)${
              accumulatedLeads.length > 0 ? ` (${accumulatedLeads.length} found)` : ""
            }...`
          );
          pollCount += 1;
          await new Promise((r) => setTimeout(r, 1200));

          const pollRes = await fetch("/api/scrape", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              action: "poll",
              jobId: data.jobId,
              runId: data.runId,
              datasetId: data.datasetId,
              activeKeyIndex: data.activeKeyIndex ?? 0,
              offset,
              limit: 100,
              searchQuery: combinedQuery,
              maxResults: chunkMax,
              customApiTokens: customKeys.length > 0 ? customKeys : undefined,
              websiteFilter,
              minStars,
              minReviews: minReviews > 0 ? minReviews : undefined,
            }),
          });
          const pollRaw = await pollRes.text();
          let pollData = {} as ScrapeResponseBody & { done?: boolean };
          try {
            pollData = JSON.parse(pollRaw) as typeof pollData;
          } catch {
            throw new Error(`Polling returned invalid response (${pollRes.status})`);
          }
          if (!pollRes.ok && pollData.done) {
            throw new Error(pollData.error || `Scraper failed (${pollRes.status})`);
          }
          if (typeof pollData.nextOffset === "number") offset = pollData.nextOffset;
          if (typeof pollData.filteredOut === "number") totalFilteredOut += pollData.filteredOut;
          if (pollData.leads?.length) accumulatedLeads.push(...pollData.leads);
          if (pollData.done) {
            data = pollData;
            if (typeof pollData.actualUsageUsd === "number") {
              totalActualUsageUsd += pollData.actualUsageUsd;
              hasUsage = true;
            }
            if (pollData.warning) lastWarning = pollData.warning;
          }
        }
      }

      const capped = accumulatedLeads.slice(0, resolvedMax);
      const existingScraped = callLeads.map(crmToScrapedLead);
      const { added, skippedCount } = deduplicateScrapedLeads(capped, existingScraped, callLeads);

      if (added.length > 0) {
        const now = new Date().toISOString();
        const freshCRM = added.map((l) => {
          const item = markLeadAsCall(scrapedToCRM(l, combinedQuery));
          item.id = `call-${l.id}`;
          if (rawCity) item.city = rawCity;
          if (nichePreset !== "all") item.niche = getNicheMeta(nichePreset).label;
          item.created_at = now;
          return item;
        });

        setCallLeads((prev) => [...freshCRM, ...prev]);
        setShowAllLeads(false);
        const firstCity = (freshCRM[0]?.city || "Local").trim().toLowerCase();
        const firstNiche = (freshCRM[0]?.niche || "Other Businesses").trim().toLowerCase();
        setActiveBatchKey(`${firstCity}|${firstNiche}|${now.slice(0, 16)}`);

        if (isSupabaseConfigured) {
          const sbRes = await upsertLeadsToSupabase(freshCRM);
          flashSync(sbRes.error ? `Saved locally (${sbRes.error})` : `Saved ${sbRes.inserted} call leads`);
        }
      }

      const filteredText = totalFilteredOut > 0 ? ` • Filtered out ${totalFilteredOut}` : "";
      const costText = hasUsage ? ` • Billed: $${totalActualUsageUsd.toFixed(4)}` : "";
      setScrapeNotice(
        lastWarning
          ? `${lastWarning}${filteredText}${costText}`
          : skippedCount > 0
            ? `Added ${added.length} calling leads${filteredText} • Skipped ${skippedCount} dupes${costText}`
            : `Added ${added.length} calling leads${filteredText}${costText}`
      );
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setScrapeNotice("Scrape cancelled.");
      } else {
        setScrapeError(err instanceof Error ? err.message : "Failed to scrape calling leads.");
      }
    } finally {
      scrapeAbortRef.current = null;
      activeRunMetaRef.current = null;
      setScrapePhase(null);
      setIsScraping(false);
    }
  }

  async function handleCancelScrape() {
    scrapeAbortRef.current?.abort();
    const meta = activeRunMetaRef.current;
    try {
      await fetch("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          jobId: meta?.jobId,
          runId: meta?.runId,
          activeKeyIndex: meta?.activeKeyIndex,
          customApiTokens: customKeys.length > 0 ? customKeys : undefined,
        }),
      });
    } catch {}
  }

  async function handleUpdateOutcome(crm: CRMLead, outcome: CallOutcome, called: boolean) {
    setLastUndoLead(crm);
    const updated = applyCallOutcomeToLead(crm, outcome, called);
    setCallLeads((prev) => prev.map((r) => (r.id === crm.id ? updated : r)));
    if (isSupabaseConfigured) {
      const res = await upsertSingleLeadToSupabase(updated);
      if (res.ok) flashSync("Saved call status");
    }
  }

  async function handleUndoLast() {
    if (!lastUndoLead) return;
    const restored = lastUndoLead;
    setLastUndoLead(null);
    setCallLeads((prev) => prev.map((r) => (r.id === restored.id ? restored : r)));
    if (isSupabaseConfigured) {
      await upsertSingleLeadToSupabase(restored);
      flashSync("Undid last update");
    }
  }

  async function handleDeleteBatch(batchKey: string) {
    const target = batches.find((b) => b.key === batchKey);
    if (!target) return;
    if (!window.confirm(`Delete ${target.count} calling leads from "${target.city}"?`)) return;
    const idSet = new Set(target.leadIds);
    setCallLeads((prev) => prev.filter((l) => !idSet.has(l.id)));
    if (isSupabaseConfigured) {
      await deleteLeadsFromSupabase(target.leadIds);
      flashSync(`Deleted ${target.count} call leads`);
    }
  }

  async function handleResetAllCallLeads() {
    if (callLeads.length === 0) return;
    if (
      !window.confirm(
        `Delete all ${callLeads.length} Cold Calling leads? Your WhatsApp QR leads will NOT be touched.`
      )
    ) {
      return;
    }
    const ids = callLeads.map((l) => l.id);
    setCallLeads([]);
    writeStorageJson(STORAGE_KEYS.callLeads, []);
    if (isSupabaseConfigured) {
      await deleteLeadsFromSupabase(ids);
    }
    setScrapeNotice("Cleared all Cold Calling leads. WhatsApp QR leads are untouched.");
  }

  function handleExportVcf(platform: VcfPlatform) {
    if (visibleLeads.length === 0) return;
    const scrapedList = visibleLeads.map((v) => v.scraped);
    void downloadVcf(
      scrapedList,
      activeBatch?.city || cityInput || "CallingList",
      platform
    );
  }

  async function handleAddSingleKey() {
    const trimmed = keyInputText.trim();
    if (!trimmed) return;
    setIsValidatingKey(true);
    setKeyValidationStatus(null);
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: trimmed }),
      });
      const json = (await res.json()) as { valid?: boolean; error?: string; username?: string };
      if (!json.valid) {
        setKeyValidationStatus(json.error || "Invalid key.");
      } else {
        const next = [...customKeys.filter((k) => k !== trimmed), trimmed];
        setCustomKeys(next);
        writeStorageJson(STORAGE_KEYS.apifyKeys, next);
        setKeyInputText("");
        setKeyValidationStatus(`Verified @${json.username || "account"} & added.`);
      }
    } catch {
      setKeyValidationStatus("Network error validating key.");
    } finally {
      setIsValidatingKey(false);
    }
  }

  async function handleSignOut() {
    await signOutUser();
    router.replace("/login");
  }

  const refreshKeys = () => {
    setIsRefreshingKeys(true);
    fetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "audit", customTokens: customKeys, refresh: true }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { totalConfigured?: number; keys?: ApifyKeySummary[] } | null) => {
        if (data && typeof data.totalConfigured === "number") {
          setTotalKeysConfigured(Math.max(1, data.totalConfigured));
        }
        if (data && Array.isArray(data.keys)) setKeySummaries(data.keys);
      })
      .catch(() => {})
      .finally(() => setIsRefreshingKeys(false));
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#F7F8FA] text-[#1D1E22]">
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        {/* Sidebar (Desktop) + Sticky Header (Mobile) */}
        <aside className="sticky top-0 z-30 flex w-full shrink-0 flex-col border-b border-[#ECEEF2] bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur lg:h-screen lg:w-64 lg:border-b-0 lg:border-r lg:pt-0">
          <div className="flex items-center justify-between px-4 py-3 lg:px-5 lg:py-6">
            <Link href="/" prefetch={true} className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1D1E22] text-[#F7D774]">
                <PhoneCall className="h-4 w-4" />
              </span>
              <div className="leading-tight">
                <p className="text-sm font-bold tracking-tight text-[#1D1E22]">LeadFlow</p>
                <p className="text-[10px] font-semibold text-slate-400">Cold Calling</p>
              </div>
            </Link>

            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#F3F4F6] text-[#1D1E22] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
          </div>

          <nav className="hidden flex-1 flex-col gap-1 px-4 lg:flex">
            <Link
              href="/"
              prefetch={true}
              className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-[#F3F4F6] hover:text-[#1D1E22]"
            >
              <Home className="h-4 w-4" />
              Dashboard
            </Link>
            <Link
              href="/scrape"
              prefetch={true}
              className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-[#F3F4F6] hover:text-[#1D1E22]"
            >
              <Layers className="h-4 w-4" />
              WhatsApp QR
            </Link>
            <Link
              href="/call"
              prefetch={true}
              className="flex items-center gap-2.5 rounded-xl bg-[#1D1E22] px-3.5 py-2.5 text-xs font-bold text-white"
            >
              <PhoneCall className="h-4 w-4 text-[#F7D774]" />
              Cold Calling
            </Link>
            <button
              type="button"
              onClick={() => setIsKeyModalOpen(true)}
              className="mt-1 flex cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold text-slate-600 transition hover:bg-[#F3F4F6] hover:text-[#1D1E22]"
            >
              <Key className="h-4 w-4" />
              API Keys ({totalKeysConfigured + customKeys.length})
            </button>
          </nav>

          {mobileNavOpen && (
            <div className="fixed inset-0 z-50 flex justify-end bg-[#1D1E22]/50 backdrop-blur-[2px] lg:hidden">
              <div className="flex-1" onClick={() => setMobileNavOpen(false)} />
              <div className="flex h-full w-72 max-w-[82vw] flex-col justify-between bg-white p-5 shadow-2xl">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-[#1D1E22]">Navigation</span>
                    <button
                      type="button"
                      onClick={() => setMobileNavOpen(false)}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F3F4F6]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Link
                      href="/"
                      onClick={() => setMobileNavOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-[#F3F4F6]"
                    >
                      <Home className="h-4 w-4" /> Dashboard
                    </Link>
                    <Link
                      href="/scrape"
                      onClick={() => setMobileNavOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-[#F3F4F6]"
                    >
                      <Layers className="h-4 w-4" /> WhatsApp QR
                    </Link>
                    <Link
                      href="/call"
                      onClick={() => setMobileNavOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl bg-[#1D1E22] px-3.5 py-2.5 text-xs font-bold text-white"
                    >
                      <PhoneCall className="h-4 w-4 text-[#F7D774]" /> Cold Calling
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileNavOpen(false);
                        setIsKeyModalOpen(true);
                      }}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-[#F3F4F6]"
                    >
                      <Key className="h-4 w-4" /> API Keys ({totalKeysConfigured + customKeys.length})
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1D1E22] py-2.5 text-xs font-bold text-white"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#F7D774]" /> Sign Out
                </button>
              </div>
            </div>
          )}

          <div className="hidden flex-col gap-2 px-5 pb-6 pt-4 lg:flex">
            <div className="rounded-2xl bg-[#FAFBFB] p-3.5 text-xs">
              <p className="truncate font-bold text-[#1D1E22]">
                {authUser?.email || initialUser.email || "LeadFlow Workspace"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">Separate Calling Pool</p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#222428] py-2.5 text-xs font-semibold text-white hover:bg-[#141518]"
            >
              <LogOut className="h-3.5 w-3.5 text-[#F7D774]" /> Sign Out
            </button>
          </div>
        </aside>

        {/* Main Cold Calling Workspace */}
        <main className="flex min-w-0 flex-1 flex-col gap-5 bg-white p-4 sm:gap-6 sm:p-6 lg:p-8">
          <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#1D1E22] sm:text-[26px]">
                Cold Calling Desk
              </h1>
              <p className="mt-0.5 text-xs font-medium text-slate-400">
                {callLeads.length} calling leads · Separate from WhatsApp QR leads
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void hydrateFromSupabase(true)}
                disabled={isSyncing}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[#F3F4F6] px-3.5 text-xs font-semibold text-[#1D1E22] hover:bg-[#E7E9EE] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                {syncBadge || (isSyncing ? "Syncing..." : "Refresh")}
              </button>
              {visibleLeads.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleExportVcf("apple")}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[#F7D774] px-3.5 text-xs font-bold text-[#1D1E22]"
                >
                  <Download className="h-3.5 w-3.5" /> Export .vcf ({visibleLeads.length})
                </button>
              )}
              {callLeads.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleResetAllCallLeads()}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-rose-50 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Reset Calling List
                </button>
              )}
            </div>
          </header>

          {/* Compact KPI Strip */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            <div className="rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-3 sm:p-4">
              <p className="text-[11px] font-semibold text-slate-400">To Call</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#1D1E22] sm:text-2xl">
                {kpis.toCall}
              </p>
            </div>
            <div className="rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-3 sm:p-4">
              <p className="text-[11px] font-semibold text-slate-400">Called</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#1D1E22] sm:text-2xl">
                {kpis.called}
              </p>
            </div>
            <div className="rounded-2xl border border-[#ECEEF2] bg-[#E9F7EF] p-3 sm:p-4">
              <p className="text-[11px] font-semibold text-[#14532D]">Hot / Callback</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#14532D] sm:text-2xl">
                {kpis.hot}
              </p>
            </div>
          </div>

          {scrapeError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              <span>{scrapeError}</span>
              {conflictJobId && (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`/api/scrape?jobId=${encodeURIComponent(conflictJobId)}`, {
                      method: "DELETE",
                    }).catch(() => {});
                    setConflictJobId(null);
                    setScrapeError(null);
                  }}
                  className="cursor-pointer rounded-full bg-rose-700 px-3 py-1 text-[11px] font-bold text-white"
                >
                  Clear Stuck Lock
                </button>
              )}
            </div>
          )}
          {scrapeNotice && (
            <div className="flex items-center justify-between rounded-2xl bg-[#E9F7EF] px-4 py-3 text-xs font-bold text-[#14532D]">
              <span>{scrapeNotice}</span>
              <button
                type="button"
                onClick={() => setScrapeNotice(null)}
                className="cursor-pointer rounded-full px-2 py-0.5 text-[11px]"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Top Split: Calling Scrape Form + Calling Batch History */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <form
              onSubmit={handleRunCallScrape}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-4 sm:rounded-[22px] sm:p-5 lg:col-span-7"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#1D1E22]">Scrape Calling List</h2>
                  <span className="rounded-full bg-[#FAF4E6] px-2.5 py-0.5 text-[10px] font-bold text-[#78350F]">
                    Call-Only Pool
                  </span>
                </div>

                <div className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 whitespace-nowrap sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => setNichePreset("all")}
                    className={`shrink-0 cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold ${
                      nichePreset === "all"
                        ? "bg-[#1D1E22] text-white"
                        : "bg-white text-slate-600 ring-1 ring-[#E5E7EB]"
                    }`}
                  >
                    Any Category
                  </button>
                  {NICHE_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setNichePreset(cat.id)}
                      className={`shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[11px] font-bold ${
                        nichePreset === cat.id
                          ? "border-[#1D1E22] bg-[#1D1E22] text-white"
                          : cat.badgeClass
                      }`}
                    >
                      {cat.shortLabel}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="space-y-1 sm:col-span-5">
                    <label htmlFor="call-query" className="block text-xs font-semibold text-[#1D1E22]">
                      Shop Category / Term
                    </label>
                    <input
                      id="call-query"
                      type="text"
                      value={queryText}
                      onChange={(e) => setQueryText(e.target.value)}
                      placeholder="e.g. hardware stores, gyms..."
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-base font-medium outline-none focus:border-[#1D1E22] sm:text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-4">
                    <label htmlFor="call-city" className="block text-xs font-semibold text-[#1D1E22]">
                      City / Area
                    </label>
                    <input
                      id="call-city"
                      type="text"
                      value={cityInput}
                      onChange={(e) => setCityInput(e.target.value)}
                      placeholder="e.g. Hanumangarh"
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-base font-medium outline-none focus:border-[#1D1E22] sm:text-xs"
                    />
                  </div>
                  <div className="space-y-1 sm:col-span-3">
                    <label htmlFor="call-limit" className="block text-xs font-semibold text-[#1D1E22]">
                      Max Leads
                    </label>
                    <input
                      id="call-limit"
                      type="text"
                      inputMode="numeric"
                      value={maxResultsDraft}
                      onChange={(e) => setMaxResultsDraft(e.target.value.replace(/[^0-9]/g, ""))}
                      onBlur={() => commitMaxDraft(maxResultsDraft)}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 font-mono text-base font-bold outline-none focus:border-[#1D1E22] sm:text-xs"
                    />
                    <p className="text-[11px] text-slate-500">
                      {maxClampHint || `Est. ~$${estimateScrapeCostUsd(Number(maxResultsDraft) || 20).toFixed(2)}`}
                    </p>
                  </div>
                </div>

                {/* Quality Filters (Live + Scrape) */}
                <div className="space-y-2 border-t border-[#ECEEF2] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-medium text-slate-500">
                    <span>
                      Filters new scrapes &amp; list below live ·{" "}
                      <strong className="font-bold text-[#1D1E22]">{visibleLeads.length} matching</strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                    <div className="space-y-1 sm:col-span-6">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Website Filter
                      </span>
                      <div className="grid grid-cols-3 gap-1 rounded-xl bg-white p-1 ring-1 ring-[#E5E7EB]">
                        {(
                          [
                            { id: "allPlaces", label: "All" },
                            { id: "withoutWebsite", label: "No Website" },
                            { id: "withWebsite", label: "Has Site" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setWebsiteFilter(opt.id)}
                            className={`cursor-pointer rounded-lg px-2 py-1.5 text-[11px] font-bold transition ${
                              websiteFilter === opt.id
                                ? "bg-[#1D1E22] text-white"
                                : "text-slate-600 hover:text-[#1D1E22]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-1 sm:col-span-3">
                      <label htmlFor="call-stars" className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Min Rating
                      </label>
                      <select
                        id="call-stars"
                        value={minStars}
                        onChange={(e) => setMinStars(e.target.value as ScrapeMinStars)}
                        className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-base font-semibold outline-none focus:border-[#1D1E22] sm:text-xs"
                      >
                        <option value="any">Any rating</option>
                        <option value="three">3.0★ &amp; up</option>
                        <option value="threeAndHalf">3.5★ &amp; up</option>
                        <option value="four">4.0★ &amp; up</option>
                        <option value="fourAndHalf">4.5★ &amp; up</option>
                      </select>
                    </div>
                    <div className="space-y-1 sm:col-span-3">
                      <label htmlFor="call-reviews" className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Min Reviews
                      </label>
                      <select
                        id="call-reviews"
                        value={minReviews}
                        onChange={(e) => setMinReviews(Number(e.target.value) || 0)}
                        className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-base font-semibold outline-none focus:border-[#1D1E22] sm:text-xs"
                      >
                        <option value={0}>Any count</option>
                        <option value={10}>10+ reviews</option>
                        <option value={20}>20+ reviews</option>
                        <option value={50}>50+ reviews</option>
                        <option value={100}>100+ reviews</option>
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {PRESET_LIMITS.map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setMaxResultsDraft(String(num))}
                      className={`cursor-pointer rounded-full px-2.5 py-1 font-mono text-[11px] font-bold ${
                        Number(maxResultsDraft) === num
                          ? "bg-[#1D1E22] text-white"
                          : "bg-white text-slate-600 ring-1 ring-[#E5E7EB]"
                      }`}
                    >
                      {num}
                    </button>
                  ))}
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-[#E5E7EB]">
                    <input
                      type="checkbox"
                      checked={forceFresh}
                      onChange={(e) => setForceFresh(e.target.checked)}
                      className="h-3 w-3 accent-[#1D1E22]"
                    />
                    Fresh
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  {isScraping && (
                    <button
                      type="button"
                      onClick={() => void handleCancelScrape()}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700"
                    >
                      <X className="h-3.5 w-3.5" /> Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isScraping || (!queryText.trim() && !cityInput.trim())}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#1D1E22] px-5 py-2.5 text-xs font-bold text-white disabled:opacity-45"
                  >
                    <Compass className={`h-3.5 w-3.5 text-[#F7D774] ${isScraping ? "animate-spin" : ""}`} />
                    {isScraping ? scrapePhase || "Scraping..." : "Scrape Calling Leads"}
                  </button>
                </div>
              </div>
            </form>

            {/* Calling Batch History */}
            <div className="flex flex-col rounded-2xl border border-[#ECEEF2] bg-white p-4 sm:rounded-[22px] sm:p-5 lg:col-span-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#1D1E22]" />
                  <h2 className="text-sm font-bold text-[#1D1E22]">Calling Batches</h2>
                </div>
                {batches.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllLeads((v) => !v)}
                    className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold ${
                      showAllLeads ? "bg-[#1D1E22] text-white" : "bg-[#F3F4F6] text-slate-600"
                    }`}
                  >
                    {showAllLeads ? "Viewing All" : `All (${callLeads.length})`}
                  </button>
                )}
              </div>

              {batches.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-[#FAFBFB] p-6 text-center text-xs text-slate-400">
                  No calling batches yet. Scrape a city or category to start dialing.
                </div>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {batches.map((b, idx) => {
                    const isSelected = !showAllLeads && activeBatch?.key === b.key;
                    return (
                      <div
                        key={b.key}
                        onClick={() => {
                          setShowAllLeads(false);
                          setActiveBatchKey(b.key);
                        }}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border p-3 transition ${
                          isSelected
                            ? "border-[#1D1E22] bg-[#FAF4E6]/60"
                            : "border-[#ECEEF2] bg-white hover:bg-[#FAFBFB]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-[#1D1E22]">{b.city}</span>
                            {idx === 0 && (
                              <span className="rounded-full bg-[#1D1E22] px-2 py-0.5 text-[9px] font-bold text-white">
                                LATEST
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">
                            {b.nicheLabel} · {formatCallTime(b.timestamp)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-bold text-[#1D1E22] ring-1 ring-[#ECEEF2]">
                            {b.count}
                          </span>
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              void handleDeleteBatch(b.key);
                            }}
                            aria-label={`Delete ${b.city} batch`}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Search & Outcome Filters */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Search shop name or number..."
                className="w-full rounded-full border border-[#ECEEF2] bg-[#FAFBFB] py-2 pl-10 pr-4 text-base outline-none focus:border-[#1D1E22] focus:bg-white sm:text-xs"
              />
            </div>

            <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 whitespace-nowrap">
              {[
                { id: "all", label: "All" },
                { id: "to_call", label: "To Call" },
                { id: "called", label: "Called" },
                { id: "interested", label: "Interested" },
                { id: "callback", label: "Callback" },
                { id: "no_answer", label: "No Answer" },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setOutcomeFilter(pill.id as typeof outcomeFilter)}
                  className={`shrink-0 cursor-pointer rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                    outcomeFilter === pill.id
                      ? "bg-[#1D1E22] text-white"
                      : "bg-[#F3F4F6] text-slate-600 hover:text-[#1D1E22]"
                  }`}
                >
                  {pill.label}
                </button>
              ))}
              {lastUndoLead && (
                <button
                  type="button"
                  onClick={() => void handleUndoLast()}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#FAF4E6] px-3 py-1.5 text-[11px] font-bold text-[#78350F]"
                >
                  <RotateCcw className="h-3 w-3" /> Undo
                </button>
              )}
            </div>
          </div>

          {/* Dialer Lead Cards */}
          {visibleLeads.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E5E7EB] bg-[#FAFBFB] p-10 text-center">
              <p className="text-sm font-bold text-[#1D1E22]">No calling leads match these filters</p>
              <p className="mt-1 text-xs text-slate-400">
                Scrape a shop category &amp; city above, or clear your active filters.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {visibleLeads.map(({ crm, scraped, outcome, serialNumber }) => {
                const reviewText = formatReviewCount(scraped.reviewsCount);
                const telNumber = scraped.whatsappPhone
                  ? `+${scraped.whatsappPhone.replace(/^\+/, "")}`
                  : scraped.phone;
                const landline = isLandlineNumber(scraped.phone);
                const cleanNotes = stripInternalLeadMarkers(crm.notes);

                return (
                  <article
                    key={crm.id}
                    className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
                      crm.msg_sent
                        ? "border-[#ECEEF2] bg-[#FAFBFB]/80 opacity-85"
                        : "border-[#ECEEF2] bg-white shadow-2xs"
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-bold text-slate-400">
                              #{String(serialNumber).padStart(2, "0")}
                            </span>
                            <h3 className="truncate text-sm font-bold text-[#1D1E22]">
                              {crm.business_name}
                            </h3>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 font-semibold text-slate-600">
                              {crm.city}
                            </span>
                            {typeof scraped.rating === "number" && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FAF4E6] px-2 py-0.5 font-bold text-[#78350F]">
                                <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                                {scraped.rating}
                                {reviewText ? ` (${reviewText})` : ""}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold ${
                                hasRealWebsite(scraped.website)
                                  ? "bg-[#E9F7EF] text-[#14532D]"
                                  : "bg-[#EEF2FF] text-[#3730A3]"
                              }`}
                            >
                              {hasRealWebsite(scraped.website) ? "Has Website" : "No Website"}
                            </span>
                            {landline && (
                              <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                                Landline
                              </span>
                            )}
                          </div>
                        </div>
                        {crm.msg_sent && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E9F7EF] px-2.5 py-0.5 text-[10px] font-bold text-[#14532D]">
                            <Check className="h-3 w-3" /> Called
                          </span>
                        )}
                      </div>

                      <p className="font-mono text-xs font-semibold text-[#1D1E22]">{telNumber}</p>
                      {cleanNotes && (
                        <p className="line-clamp-1 text-[11px] text-slate-400">{cleanNotes}</p>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {OUTCOME_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => void handleUpdateOutcome(crm, opt.id, true)}
                            className={`cursor-pointer rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                              outcome === opt.id
                                ? opt.activeClass
                                : "bg-[#F3F4F6] text-slate-600 hover:text-[#1D1E22]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <a
                          href={`tel:${telNumber.replace(/\s+/g, "")}`}
                          onClick={() => {
                            if (!crm.msg_sent) {
                              void handleUpdateOutcome(crm, outcome, true);
                            }
                          }}
                          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1D1E22] px-4 text-xs font-bold text-white transition hover:bg-[#2F3137]"
                        >
                          <PhoneCall className="h-3.5 w-3.5 text-[#F7D774]" />
                          Call Now
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(telNumber);
                            setCopiedId(crm.id);
                            setTimeout(() => setCopiedId((p) => (p === crm.id ? null : p)), 1800);
                          }}
                          className="inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-full bg-[#F3F4F6] px-3.5 text-xs font-semibold text-[#1D1E22] hover:bg-[#E7E9EE]"
                        >
                          {copiedId === crm.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedId === crm.id ? "Copied" : "Copy"}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUpdateOutcome(crm, crm.msg_sent ? "none" : outcome, !crm.msg_sent)}
                          className="inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-full bg-[#FAFBFB] px-3.5 text-xs font-semibold text-slate-600 ring-1 ring-[#ECEEF2] hover:text-[#1D1E22]"
                        >
                          {crm.msg_sent ? "Undo" : "Mark Called"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {isKeyModalOpen && (
        <KeyPoolModal
          open={isKeyModalOpen}
          onClose={() => setIsKeyModalOpen(false)}
          keyInputText={keyInputText}
          setKeyInputText={setKeyInputText}
          isValidatingKey={isValidatingKey}
          keyValidationStatus={keyValidationStatus}
          customKeys={customKeys}
          onAddSingleKey={handleAddSingleKey}
          onRemoveCustomKey={(idx) => {
            const next = customKeys.filter((_, i) => i !== idx);
            setCustomKeys(next);
            writeStorageJson(STORAGE_KEYS.apifyKeys, next);
          }}
          keySummaries={keySummaries}
          isRefreshingKeys={isRefreshingKeys}
          onRefreshKeys={refreshKeys}
        />
      )}
    </div>
  );
}
