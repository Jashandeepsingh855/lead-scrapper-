"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import gsap from "gsap";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Compass,
  Copy,
  Download,
  ExternalLink,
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
  SlidersHorizontal,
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
import type { CRMCheckField, CRMLead } from "@/lib/crm-types";
import {
  estimateScrapeCostUsd,
  hasRealWebsite,
  MIN_STARS_NUMERIC,
  splitScrapeChunks,
  type ApifyKeySummary,
} from "@/lib/apify";
import {
  buildLeadNotes,
  clearCachedLeadState,
  crmToScrapedLead,
  deriveScrapeBatches,
  filterLeadsByChannel,
  formatReviewCount,
  isClientBooted,
  markClientBooted,
  readCachedJson,
  scrapedToCRM,
  type ScrapeBatchSummary,
} from "@/lib/crm";
import {
  buildLeadOutreachMessage,
  classifyNiche,
  computeOpportunity,
  deduplicateScrapedLeads,
  DEFAULT_OFFER_CONFIG,
  getNicheMeta,
  isFollowUpDue,
  loadOfferSettings,
  NICHE_CATEGORIES,
  saveOfferSettings,
  upsertNoteTag,
  type LeadTemplateOverride,
  type NicheCategory,
  type NicheFilter,
  type OfferSettingsConfig,
} from "@/lib/offers";
import {
  deleteAllLeadsFromSupabase,
  deleteLeadsFromSupabase,
  fetchLeadsFromSupabase,
  getCachedMemoryLeads,
  getCachedMemorySettings,
  isSupabaseConfigured,
  loadAgencySettingsFromSupabase,
  saveAgencySettingsToSupabase,
  signOutUser,
  subscribeAuthChanges,
  upsertLeadsToSupabase,
  upsertSingleLeadToSupabase,
  type SupabaseAuthUser,
} from "@/lib/supabase";
import {
  buildTelUrl,
  openWhatsAppChat,
} from "@/lib/whatsapp";
import { buildSequentialContactName, downloadVcf } from "@/lib/vcf";

const LeadDrawer = dynamic(() => import("@/components/LeadDrawer"), { ssr: false });
const OfferSettingsDrawer = dynamic(() => import("@/components/OfferSettingsDrawer"), {
  ssr: false,
});
const KeyPoolModal = dynamic(
  () => import("@/components/DashboardModals").then((m) => m.KeyPoolModal),
  { ssr: false }
);

const PRESET_LIMITS = [15, 25, 50, 100];

type ScrapeStatusFilter =
  | "all"
  | "pending"
  | "msg_sent"
  | "followup_due"
  | "replied"
  | "demo_sent"
  | "delivered";

type ScrapeSortField = "newest" | "business_name" | "city" | "niche";

const ROW_STAGES: { key: CRMCheckField; label: string; activeCls: string }[] = [
  { key: "msg_sent", label: "Msg Sent", activeCls: "bg-[#F1EEFC] text-[#3B2E7E]" },
  { key: "replied", label: "Replied", activeCls: "bg-[#E9F7EF] text-[#14532D]" },
  { key: "demo_sent", label: "Demo", activeCls: "bg-[#FAF4E6] text-[#78350F]" },
  { key: "delivered", label: "Delivered", activeCls: "bg-[#18191C] text-white" },
];

export default function ScrapeLeadsClient({
  initialUser,
}: {
  initialUser: { id: string; email?: string; fullName?: string };
}) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);

  // Auth & Sync State
  const [authUser, setAuthUser] = useState<SupabaseAuthUser | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncBadgeText, setSyncBadgeText] = useState<string | null>(null);

  // Scraper Form State
  const [nichePreset, setNichePreset] = useState<NicheFilter>("all");
  const [queryText, setQueryText] = useState("");
  const [cityInput, setCityInput] = useState("");
  const [maxResultsDraft, setMaxResultsDraft] = useState<string>("20");
  const [maxClampHint, setMaxClampHint] = useState<string | null>(null);
  const [websiteFilter, setWebsiteFilter] = useState<ScrapeWebsiteFilter>("allPlaces");
  const [minStars, setMinStars] = useState<ScrapeMinStars>("any");
  const [minReviews, setMinReviews] = useState<number>(0);
  const [isScraping, setIsScraping] = useState(false);
  const [scrapePhase, setScrapePhase] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [conflictJobId, setConflictJobId] = useState<string | null>(null);
  const [forceFresh, setForceFresh] = useState(false);
  const scrapeAbortRef = useRef<AbortController | null>(null);
  const activeRunMetaRef = useRef<{
    jobId?: string;
    runId?: string;
    activeKeyIndex?: number;
  } | null>(null);
  const [scrapeError, setScrapeError] = useState<string | null>(null);
  const [scrapeNotice, setScrapeNotice] = useState<string | null>(null);

  // Key Pool State
  const [customKeys, setCustomKeys] = useState<string[]>(() =>
    isClientBooted() ? readCachedJson<string[]>("leadflow_apify_keys", []) : []
  );
  const [keyInputText, setKeyInputText] = useState("");
  const [keyValidationStatus, setKeyValidationStatus] = useState<string | null>(null);
  const [isValidatingKey, setIsValidatingKey] = useState(false);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [totalKeysConfigured, setTotalKeysConfigured] = useState<number>(1);
  const [keySummaries, setKeySummaries] = useState<ApifyKeySummary[]>([]);
  const [isRefreshingKeys, setIsRefreshingKeys] = useState(false);

  // Leads, Config & Per-Lead Overrides (0ms cache-first on client route transitions)
  const [crmLeads, setCrmLeads] = useState<CRMLead[]>(() =>
    isClientBooted()
      ? getCachedMemoryLeads() ?? readCachedJson<CRMLead[]>("leadflow_crm_leads", [])
      : []
  );
  const [offerConfig, setOfferConfig] = useState<OfferSettingsConfig>(() =>
    isClientBooted()
      ? getCachedMemorySettings()?.config ?? loadOfferSettings()
      : DEFAULT_OFFER_CONFIG
  );
  const [dailyLimit, setDailyLimit] = useState<number>(() =>
    isClientBooted() ? getCachedMemorySettings()?.dailyLimit ?? 20 : 20
  );
  const [batchSize, setBatchSize] = useState<number>(() =>
    isClientBooted() ? getCachedMemorySettings()?.batchSize ?? 5 : 5
  );
  const [leadTemplateOverrides, setLeadTemplateOverrides] = useState<
    Record<string, LeadTemplateOverride>
  >(() =>
    isClientBooted()
      ? readCachedJson<Record<string, LeadTemplateOverride>>(
          "leadflow_template_overrides_v1",
          {}
        )
      : {}
  );
  const [calledIds, setCalledIds] = useState<Set<string>>(() =>
    isClientBooted()
      ? new Set(readCachedJson<string[]>("leadflow_called_ids", []))
      : new Set()
  );
  const [starredIds, setStarredIds] = useState<Set<string>>(() =>
    isClientBooted()
      ? new Set(readCachedJson<string[]>("leadflow_starred_ids", []))
      : new Set()
  );

  // Filters, Sorting & Batch Selection
  const [showAllLeads, setShowAllLeads] = useState(false);
  const [activeBatchKey, setActiveBatchKey] = useState<string | null>(null);
  const [confirmDeleteBatchKey, setConfirmDeleteBatchKey] = useState<string | null>(null);
  const [deletingBatchKey, setDeletingBatchKey] = useState<string | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [isResettingAll, setIsResettingAll] = useState(false);
  const [searchFilter, setSearchFilter] = useState("");
  const [cityFilter, setCityFilter] = useState<string>("all");
  const [nicheFilter, setNicheFilter] = useState<NicheFilter>("all");
  const [statusFilter, setStatusFilter] = useState<ScrapeStatusFilter>("all");
  const [sortBy, setSortBy] = useState<ScrapeSortField>("newest");

  // UI Drawers & Feedback
  const [selectedCrmLead, setSelectedCrmLead] = useState<CRMLead | null>(null);
  const [openDrawerInOverride, setOpenDrawerInOverride] = useState(false);
  const [isOfferDrawerOpen, setIsOfferDrawerOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showWorkspaceFilters, setShowWorkspaceFilters] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isMounted, setIsMounted] = useState(() => isClientBooted());
  const [nowMs, setNowMs] = useState(() => (isClientBooted() ? Date.now() : 0));

  const hydrateFromSupabase = useCallback(async (force = false) => {
    if (!isSupabaseConfigured) return;
    setIsSyncing(true);
    try {
      const [settingsRes, sbLeads] = await Promise.all([
        loadAgencySettingsFromSupabase(),
        fetchLeadsFromSupabase(force ? { force: true } : undefined),
      ]);
      if (settingsRes) {
        setOfferConfig(settingsRes.config);
        setDailyLimit(settingsRes.dailyLimit);
        setBatchSize(settingsRes.batchSize);
      }
      if (sbLeads !== null) {
        if (sbLeads.length === 0) {
          clearCachedLeadState();
          setCrmLeads([]);
          setSelectedCrmLead(null);
          setCalledIds(new Set());
          setStarredIds(new Set());
          setLeadTemplateOverrides({});
          setActiveBatchKey(null);
          setShowAllLeads(false);
        } else {
          setCrmLeads((prev) => {
            const whatsappOnly = filterLeadsByChannel(sbLeads, "whatsapp");
            const map = new Map<string, CRMLead>();
            filterLeadsByChannel(prev, "whatsapp").forEach((l) => map.set(l.id || l.contact, l));
            whatsappOnly.forEach((l) => {
              const k = l.id || l.contact;
              map.set(k, { ...(map.get(k) || {}), ...l });
            });
            return Array.from(map.values());
          });
        }
        if (force) {
          flashSync(`Synced ${sbLeads.length} leads`);
        }
      } else if (force) {
        setScrapeError("Could not reach Supabase right now. Check connection and try again.");
      }
    } finally {
      setIsSyncing(false);
    }
  }, []);

  // Load local cache (on cold boot) + silent background Supabase revalidation
  useEffect(() => {
    const needsColdHydrate = !isClientBooted();
    const raf = needsColdHydrate
      ? requestAnimationFrame(() => {
          markClientBooted();
          setIsMounted(true);
          setNowMs(Date.now());
          try {
            const memLeads = getCachedMemoryLeads();
            if (memLeads && memLeads.length > 0) {
              setCrmLeads(memLeads);
            } else {
              const savedCrm = localStorage.getItem("leadflow_crm_leads");
              if (savedCrm) {
                const parsed = JSON.parse(savedCrm);
                if (Array.isArray(parsed)) setCrmLeads(parsed);
              }
            }
            const savedKeys = localStorage.getItem("leadflow_apify_keys");
            if (savedKeys) {
              const parsed = JSON.parse(savedKeys);
              if (Array.isArray(parsed)) setCustomKeys(parsed);
            }
            const savedCalled = localStorage.getItem("leadflow_called_ids");
            if (savedCalled) {
              const parsed = JSON.parse(savedCalled);
              if (Array.isArray(parsed)) setCalledIds(new Set(parsed));
            }
            const savedStarred = localStorage.getItem("leadflow_starred_ids");
            if (savedStarred) {
              const parsed = JSON.parse(savedStarred);
              if (Array.isArray(parsed)) setStarredIds(new Set(parsed));
            }
            const savedOverrides = localStorage.getItem("leadflow_template_overrides_v1");
            if (savedOverrides) {
              const parsed = JSON.parse(savedOverrides);
              if (parsed && typeof parsed === "object") setLeadTemplateOverrides(parsed);
            }
            setOfferConfig(getCachedMemorySettings()?.config ?? loadOfferSettings());
          } catch {}
        })
      : 0;

    const initialCustomKeys = readCachedJson<string[]>("leadflow_apify_keys", []);
    fetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "audit",
        customTokens: initialCustomKeys,
        refresh: false,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { totalConfigured?: number; keys?: ApifyKeySummary[] } | null) => {
        if (data && typeof data.totalConfigured === "number") {
          setTotalKeysConfigured(Math.max(1, data.totalConfigured));
        }
        if (data && Array.isArray(data.keys)) {
          setKeySummaries(data.keys);
        }
      })
      .catch(() => {});

    if (!isSupabaseConfigured) {
      router.replace("/login");
      return () => {
        if (raf) cancelAnimationFrame(raf);
      };
    }

    // initialUser was verified by requirePageUser() on the server; revalidate directly without extra auth waterfall
    let active = true;
    Promise.resolve().then(() => {
      if (active) void hydrateFromSupabase();
    });

    const unsub = subscribeAuthChanges((event, user) => {
      setAuthUser(user);
      if (user && (event === "TOKEN_REFRESHED" || (event === "SIGNED_IN" && user.id !== initialUser.id))) {
        hydrateFromSupabase();
      } else if (event === "SIGNED_OUT") {
        setCrmLeads([]);
        router.replace("/login");
        router.refresh();
      }
    });

    return () => {
      active = false;
      if (raf) cancelAnimationFrame(raf);
      unsub();
    };
  }, [hydrateFromSupabase, initialUser.id, router]);

  // Persist local cache & template overrides cleanly (never clear on transient empty state)
  useEffect(() => {
    if (!isMounted) return;
    try {
      if (crmLeads.length > 0) {
        localStorage.setItem("leadflow_crm_leads", JSON.stringify(crmLeads));
      }
      if (calledIds.size > 0) {
        localStorage.setItem("leadflow_called_ids", JSON.stringify(Array.from(calledIds)));
      }
      if (starredIds.size > 0) {
        localStorage.setItem("leadflow_starred_ids", JSON.stringify(Array.from(starredIds)));
      }
      if (Object.keys(leadTemplateOverrides).length > 0) {
        localStorage.setItem(
          "leadflow_template_overrides_v1",
          JSON.stringify(leadTemplateOverrides)
        );
      }
      saveOfferSettings(offerConfig);
    } catch {}
  }, [isMounted, crmLeads, calledIds, starredIds, leadTemplateOverrides, offerConfig]);

  // Subtle entrance animation only on initial cold paint (0ms instant switch afterward)
  const hasAnimatedScrapeRef = useRef(isClientBooted());
  useEffect(() => {
    if (!isMounted || !containerRef.current || hasAnimatedScrapeRef.current) return;
    hasAnimatedScrapeRef.current = true;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".scrape-card",
        { y: 10, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.28, stagger: 0.04, ease: "power2.out", clearProps: "transform" }
      );
    }, containerRef);
    return () => ctx.revert();
  }, [isMounted]);

  // Derived Scrape History Batches & Filter Options
  const batches = useMemo(() => deriveScrapeBatches(crmLeads), [crmLeads]);

  const activeBatch = useMemo(() => {
    if (showAllLeads || batches.length === 0) return null;
    return (activeBatchKey ? batches.find((b) => b.key === activeBatchKey) : null) ?? batches[0];
  }, [batches, activeBatchKey, showAllLeads]);

  const isViewingLatestBatch =
    !showAllLeads && batches.length > 0 && activeBatch?.key === batches[0].key;

  const uniqueCities = useMemo(() => {
    const s = new Set<string>();
    crmLeads.forEach((l) => l.city?.trim() && s.add(l.city.trim()));
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [crmLeads]);

  const visibleLeads = useMemo(() => {
    const batchIdSet = activeBatch ? new Set(activeBatch.leadIds) : null;
    const q = searchFilter.trim().toLowerCase();

    const batchRows = crmLeads
      .filter((crm) => !batchIdSet || batchIdSet.has(crm.id))
      .map((crm) => {
        const scraped = crmToScrapedLead(crm);
        const nicheCategory = classifyNiche(
          crm._category || crm.niche,
          crm.business_name,
          `${crm.niche} ${crm.city}`
        );
        return { crm, scraped, nicheCategory, opportunity: computeOpportunity(scraped) };
      });

    batchRows.sort((a, b) => {
      if (sortBy === "business_name") {
        return a.crm.business_name.localeCompare(b.crm.business_name);
      }
      if (sortBy === "city") {
        return a.crm.city.localeCompare(b.crm.city) || a.crm.business_name.localeCompare(b.crm.business_name);
      }
      if (sortBy === "niche") {
        return a.nicheCategory.localeCompare(b.nicheCategory) || a.crm.business_name.localeCompare(b.crm.business_name);
      }
      const ta = a.crm.created_at || a.crm.last_updated || "";
      const tb = b.crm.created_at || b.crm.last_updated || "";
      return tb.localeCompare(ta);
    });

    const filtered = batchRows
      .map((item, idx) => ({ ...item, serialNumber: idx + 1 }))
      .filter(({ crm, scraped, nicheCategory, serialNumber }) => {
        if (cityFilter !== "all" && crm.city.trim().toLowerCase() !== cityFilter.toLowerCase()) {
          return false;
        }
        if (nicheFilter !== "all" && nicheCategory !== nicheFilter) return false;

        // Live-filter displayed leads using the exact same Website / Rating / Reviews controls
        if (websiteFilter === "withoutWebsite" && hasRealWebsite(scraped.website)) {
          return false;
        }
        if (websiteFilter === "withWebsite" && !hasRealWebsite(scraped.website)) {
          return false;
        }
        if (minStars !== "any") {
          const threshold = MIN_STARS_NUMERIC[minStars];
          if (typeof scraped.rating !== "number" || scraped.rating < threshold) {
            return false;
          }
        }
        if (minReviews > 0) {
          if (typeof scraped.reviewsCount !== "number" || scraped.reviewsCount < minReviews) {
            return false;
          }
        }

        if (statusFilter === "pending" && crm.msg_sent) return false;
        if (statusFilter === "msg_sent" && !crm.msg_sent) return false;
        if (statusFilter === "followup_due" && !isFollowUpDue(crm, nowMs)) return false;
        if (statusFilter === "replied" && !crm.replied) return false;
        if (statusFilter === "demo_sent" && !crm.demo_sent) return false;
        if (statusFilter === "delivered" && !crm.delivered) return false;

        if (!q) return true;
        const paddedSerial = `#${String(serialNumber).padStart(2, "0")}`;
        const rawSerial = `#${serialNumber}`;
        return (
          paddedSerial.includes(q) ||
          rawSerial.includes(q) ||
          String(serialNumber) === q ||
          crm.business_name.toLowerCase().includes(q) ||
          crm.city.toLowerCase().includes(q) ||
          crm.niche.toLowerCase().includes(q) ||
          scraped.phone.toLowerCase().includes(q) ||
          crm.notes.toLowerCase().includes(q)
        );
      });

    if (statusFilter !== "all") return filtered;
    // Keep unsent leads at the top so newly messaged leads move behind the queue automatically
    const unsent = filtered.filter((r) => !r.crm.msg_sent);
    const sent = filtered.filter((r) => r.crm.msg_sent);
    return [...unsent, ...sent];
  }, [
    crmLeads,
    activeBatch,
    searchFilter,
    cityFilter,
    nicheFilter,
    statusFilter,
    websiteFilter,
    minStars,
    minReviews,
    sortBy,
    nowMs,
  ]);

  function flashSync(text: string) {
    setSyncBadgeText(text);
    setTimeout(() => setSyncBadgeText((prev) => (prev === text ? null : prev)), 3500);
  }

  function updateLocalLead(id: string, patch: Partial<CRMLead>) {
    const now = new Date().toISOString();
    setCrmLeads((prev) =>
      prev.map((l) => (l.id === id ? { ...l, ...patch, last_updated: now } : l))
    );
    setSelectedCrmLead((prev) =>
      prev && prev.id === id ? { ...prev, ...patch, last_updated: now } : prev
    );
  }

  function commitMaxResultsDraft(raw: string): number {
    const trimmed = raw.trim();
    const parsed = parseInt(trimmed, 10);
    if (!trimmed || Number.isNaN(parsed) || parsed < 1) {
      setMaxResultsDraft("20");
      setMaxClampHint(null);
      return 20;
    }
    if (parsed > 500) {
      setMaxResultsDraft("500");
      setMaxClampHint("Maximum limit is 500 leads (clamped to 500).");
      return 500;
    }
    setMaxResultsDraft(String(parsed));
    setMaxClampHint(null);
    return parsed;
  }

  async function handleRunScraper(e: React.FormEvent) {
    e.preventDefault();
    const resolvedMax = commitMaxResultsDraft(maxResultsDraft);
    const rawQuery = queryText.trim();
    const rawCity = cityInput.trim();
    const combinedQuery =
      rawQuery && rawCity && !rawQuery.toLowerCase().includes(rawCity.toLowerCase())
        ? `${rawQuery} in ${rawCity}`
        : rawQuery || rawCity;

    if (!combinedQuery) {
      setScrapeError("Enter a business niche/query or city to scrape.");
      return;
    }

    const jobId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : undefined;
    const controller = new AbortController();
    scrapeAbortRef.current = controller;

    setIsScraping(true);
    setActiveJobId(jobId ?? null);
    setConflictJobId(null);
    setScrapePhase("Starting Apify actor...");
    setScrapeError(null);
    setScrapeNotice(null);

    const phaseTimer = setTimeout(() => {
      setScrapePhase("Polling actor run & collecting places...");
    }, 2200);

    try {
      const chunks = splitScrapeChunks(resolvedMax, 100);
      const accumulatedLeads: ScrapedLead[] = [];
      let totalRawCount = 0;
      let totalFilteredOut = 0;
      let totalActualUsageUsd = 0;
      let hasUsage = false;
      let reusedCached = false;
      let lastWarning: string | undefined;

      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        const chunkMax = chunks[cIdx];
        const chunkJobId =
          cIdx === 0
            ? jobId
            : typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? crypto.randomUUID()
              : undefined;
        const chunkPrefix = chunks.length > 1 ? `Chunk ${cIdx + 1}/${chunks.length} • ` : "";
        setScrapePhase(`${chunkPrefix}Starting Apify actor...`);

        const startRes = await fetch("/api/scrape", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            action: "start",
            searchQuery: combinedQuery,
            maxResults: chunkMax,
            customApiTokens: customKeys.length > 0 ? customKeys : undefined,
            jobId: chunkJobId,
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
          if (startRes.status === 409 && data.jobId) {
            setConflictJobId(data.jobId);
          }
          throw new Error(data.error || `Scraper failed (${startRes.status})`);
        }

        activeRunMetaRef.current = {
          jobId: data.jobId,
          runId: data.runId,
          activeKeyIndex: data.activeKeyIndex,
        };

        if (data.reusedCachedResult) reusedCached = true;
        if (typeof data.totalRaw === "number") totalRawCount += data.totalRaw;
        if (typeof data.filteredOut === "number") totalFilteredOut += data.filteredOut;
        if (data.leads?.length) accumulatedLeads.push(...data.leads);
        if (data.warning) lastWarning = data.warning;

        // Poll in fast 1.2s hops with incremental offset streaming
        let pollCount = 0;
        let offset = data.nextOffset ?? 0;
        const maxPolls = 180; // 180 * 1.2s = ~216s
        while (!data.done) {
          if (controller.signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }
          if (pollCount >= maxPolls) {
            await fetch("/api/scrape", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "cancel",
                jobId: data.jobId,
                runId: data.runId,
                activeKeyIndex: data.activeKeyIndex,
                customApiTokens: customKeys.length > 0 ? customKeys : undefined,
              }),
            }).catch(() => {});
            throw new Error("Scrape timed out and remote run was aborted.");
          }

          const elapsedSec = Math.max(1, Math.round(pollCount * 1.2));
          const streamLabel = accumulatedLeads.length > 0 ? ` (${accumulatedLeads.length} found)` : "";
          setScrapePhase(`${chunkPrefix}Polling Apify (${elapsedSec}s)${streamLabel}...`);
          pollCount += 1;
          await new Promise((r) => setTimeout(r, 1200));
          if (controller.signal.aborted) {
            throw new DOMException("Aborted", "AbortError");
          }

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
          let pollData = {} as ScrapeResponseBody & { done?: boolean; runStatus?: string };
          try {
            pollData = JSON.parse(pollRaw) as typeof pollData;
          } catch {
            throw new Error(`Polling returned invalid response (${pollRes.status})`);
          }
          if (!pollRes.ok && pollData.done) {
            throw new Error(pollData.error || `Scraper failed (${pollRes.status})`);
          }

          if (typeof pollData.nextOffset === "number") {
            offset = pollData.nextOffset;
          }
          if (typeof pollData.totalRaw === "number") totalRawCount += pollData.totalRaw;
          if (typeof pollData.filteredOut === "number") totalFilteredOut += pollData.filteredOut;
          if (Array.isArray(pollData.leads) && pollData.leads.length > 0) {
            accumulatedLeads.push(...pollData.leads);
          }
          if (pollData.done) {
            data = pollData;
            if (typeof pollData.actualUsageUsd === "number") {
              totalActualUsageUsd += pollData.actualUsageUsd;
              hasUsage = true;
            }
            if (pollData.warning) lastWarning = pollData.warning;
            setScrapePhase(`${chunkPrefix}Saving dataset...`);
          }
        }
      }

      const cappedLeads = accumulatedLeads.slice(0, resolvedMax);
      const data: ScrapeResponseBody = {
        leads: cappedLeads,
        totalRaw: totalRawCount || accumulatedLeads.length,
        filteredOut: totalFilteredOut,
        reusedCachedResult: reusedCached,
        actualUsageUsd: hasUsage ? Number(totalActualUsageUsd.toFixed(4)) : null,
        warning: lastWarning,
      };

      const existingScraped = crmLeads.map(crmToScrapedLead);
      const { added, skippedCount } = deduplicateScrapedLeads(
        data.leads,
        existingScraped,
        crmLeads
      );

      if (added.length > 0) {
        const now = new Date().toISOString();
        const freshCRM: CRMLead[] = added.map((l) => {
          const item = scrapedToCRM(l, combinedQuery);
          if (rawCity) item.city = rawCity;
          if (nichePreset !== "all") {
            item.niche = getNicheMeta(nichePreset).label;
          }
          item.created_at = now;
          return item;
        });

        setCrmLeads((prev) => [...freshCRM, ...prev]);

        const firstCity = (freshCRM[0]?.city || "Local").trim().toLowerCase();
        const firstNiche = (freshCRM[0]?.niche || "Other Businesses").trim().toLowerCase();
        const freshBatchKey = `${firstCity}|${firstNiche}|${now.slice(0, 16)}`;
        setShowAllLeads(false);
        setActiveBatchKey(freshBatchKey);
        setCityFilter("all");
        setNicheFilter("all");
        setStatusFilter("all");
        setSearchFilter("");

        if (isSupabaseConfigured) {
          const sbRes = await upsertLeadsToSupabase(freshCRM);
          if (sbRes.error) {
            flashSync(`Saved locally (${sbRes.error})`);
          } else {
            flashSync(
              `Saved ${sbRes.inserted} to Supabase${sbRes.skipped ? ` (${sbRes.skipped} dupes)` : ""}`
            );
          }
        }
      }

      const filteredSuffix =
        data.filteredOut > 0 ? ` • Filtered out ${data.filteredOut}` : "";
      const costSuffix =
        typeof data.actualUsageUsd === "number"
          ? ` • Actual Apify billed: $${data.actualUsageUsd.toFixed(4)}`
          : data.reusedCachedResult
            ? " • Reused recent cache ($0.00)"
            : "";
      setScrapeNotice(
        data.warning
          ? `${data.warning}${filteredSuffix}${costSuffix}`
          : skippedCount > 0
            ? `Added ${added.length} new leads${filteredSuffix} • Skipped ${skippedCount} duplicates${costSuffix}`
            : `Added ${added.length} new leads to workspace${filteredSuffix}${costSuffix}`
      );
      if (added.length === 0 && rawCity) setCityFilter("all");
      if (added.length === 0 && nichePreset !== "all") setNicheFilter(nichePreset);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setScrapeNotice("Scrape cancelled and remote actor run aborted.");
      } else {
        setScrapeError(err instanceof Error ? err.message : "Failed to scrape leads.");
      }
    } finally {
      clearTimeout(phaseTimer);
      scrapeAbortRef.current = null;
      activeRunMetaRef.current = null;
      setActiveJobId(null);
      setScrapePhase(null);
      setIsScraping(false);
    }
  }

  async function handleCancelScrape() {
    if (scrapeAbortRef.current) {
      scrapeAbortRef.current.abort();
    }
    const meta = activeRunMetaRef.current;
    try {
      await fetch("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "cancel",
          jobId: meta?.jobId ?? activeJobId,
          runId: meta?.runId,
          activeKeyIndex: meta?.activeKeyIndex,
          customApiTokens: customKeys.length > 0 ? customKeys : undefined,
        }),
      });
    } catch {}
  }

  async function handleToggleStage(lead: ScrapedLead, field: CRMCheckField) {
    const existing = crmLeads.find((c) => c.id === lead.id);
    if (!existing) return;
    const nextVal = !existing[field];
    const now = new Date().toISOString();
    const patch: Partial<CRMLead> = {
      [field]: nextVal,
      last_updated: now,
      ...(field === "msg_sent" && nextVal && !existing.msg_sent_at ? { msg_sent_at: now } : {}),
    };
    const updated: CRMLead = { ...existing, ...patch };
    updateLocalLead(existing.id, patch);
    const res = await upsertSingleLeadToSupabase(updated);
    if (res.ok) flashSync("Synced stage");
  }

  async function handleSaveNotes(lead: ScrapedLead, notes: string) {
    const existing = crmLeads.find((c) => c.id === lead.id);
    if (!existing) return;
    const patch: Partial<CRMLead> = { notes, last_updated: new Date().toISOString() };
    const updated: CRMLead = { ...existing, ...patch };
    updateLocalLead(existing.id, patch);
    const res = await upsertSingleLeadToSupabase(updated);
    if (res.ok) flashSync("Saved note");
  }

  function handleDirectCall(lead: ScrapedLead) {
    setCalledIds((prev) => new Set([...prev, lead.id]));
    const existing = crmLeads.find((c) => c.id === lead.id);
    if (!existing) return;
    const updatedNotes = upsertNoteTag(existing.notes || buildLeadNotes(lead), "Call", "Dialed");
    const updated: CRMLead = {
      ...existing,
      notes: updatedNotes,
      last_updated: new Date().toISOString(),
    };
    updateLocalLead(existing.id, { notes: updatedNotes });
    upsertSingleLeadToSupabase(updated).then((r) => r.ok && flashSync("Logged call"));
  }

  async function handleSendWhatsApp(
    lead: ScrapedLead,
    mode: "desktop" | "web",
    customMessage?: string,
    explicitOfferLabel?: string
  ) {
    const existing = crmLeads.find((c) => c.id === lead.id);
    const niche = classifyNiche(
      existing?._category || existing?.niche || lead.category,
      lead.title,
      existing?.city
    );
    const override = leadTemplateOverrides[lead.id];
    const built = buildLeadOutreachMessage(lead, offerConfig, {
      nicheOverride: niche,
      city: existing?.city || "",
      templateOverride: override,
    });
    const resolvedLabel = explicitOfferLabel || built.offerLabel;
    const msg = customMessage ?? built.message;

    if (existing) {
      const now = new Date().toISOString();
      const updatedNotes = upsertNoteTag(existing.notes || buildLeadNotes(lead), "Offer", resolvedLabel);
      const updated: CRMLead = {
        ...existing,
        msg_sent: true,
        notes: updatedNotes,
        msg_sent_at: existing.msg_sent_at || now,
        last_updated: now,
      };
      updateLocalLead(existing.id, {
        msg_sent: true,
        notes: updatedNotes,
        msg_sent_at: updated.msg_sent_at,
      });
      upsertSingleLeadToSupabase(updated).then((r) => r.ok && flashSync("Synced outreach"));
    }

    openWhatsAppChat(
      lead.whatsappPhone || lead.phone,
      msg,
      mode,
      offerConfig.whatsappApp || "business"
    );
  }

  function handleSendQuote(
    lead: ScrapedLead,
    quoteMessage: string,
    total: number,
    summary: string
  ) {
    const existing = crmLeads.find((c) => c.id === lead.id);
    if (existing) {
      const now = new Date().toISOString();
      const updatedNotes = upsertNoteTag(
        existing.notes || buildLeadNotes(lead),
        "Quote",
        `₹${total.toLocaleString("en-IN")} · ${summary}`
      );
      const updated: CRMLead = {
        ...existing,
        msg_sent: true,
        demo_sent: true,
        quote_amount: total,
        notes: updatedNotes,
        msg_sent_at: existing.msg_sent_at || now,
        last_updated: now,
      };
      updateLocalLead(existing.id, updated);
      upsertSingleLeadToSupabase(updated).then((r) => r.ok && flashSync("Synced quote"));
    }
    openWhatsAppChat(
      lead.whatsappPhone || lead.phone,
      quoteMessage,
      "web",
      offerConfig.whatsappApp || "business"
    );
  }

  async function handleAddSingleKey() {
    const trimmed = keyInputText.trim();
    if (!trimmed) return;
    setIsValidatingKey(true);
    setKeyValidationStatus("Validating key...");
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: trimmed }),
      });
      const data = (await res.json()) as { valid: boolean; username?: string; error?: string };
      if (!res.ok || !data.valid) {
        setKeyValidationStatus(`Invalid key: ${data.error || "Unauthorized"}`);
      } else {
        const next = Array.from(new Set([...customKeys, trimmed]));
        setCustomKeys(next);
        localStorage.setItem("leadflow_apify_keys", JSON.stringify(next));
        setKeyInputText("");
        setKeyValidationStatus(`Verified (${data.username || "active"})`);
        setTimeout(() => setKeyValidationStatus(null), 3000);
      }
    } catch {
      setKeyValidationStatus("Validation failed");
    } finally {
      setIsValidatingKey(false);
    }
  }

  function handleExportVisibleVcf(platform: VcfPlatform) {
    if (visibleLeads.length === 0) return;
    const scrapedList = visibleLeads.map((v) => v.scraped);
    const loc =
      activeBatch?.city ||
      (cityFilter !== "all" ? cityFilter : cityInput.trim() || "Local");
    void downloadVcf(scrapedList, loc, platform).then((outcome) => {
      if (outcome === "shared") {
        setScrapeNotice(
          `iPhone batch ready (${scrapedList.length} leads) — tap "Contacts" in the Share Sheet and choose "Add All ${scrapedList.length} Contacts".`
        );
      } else if (outcome === "downloaded") {
        flashSync(`Exported ${scrapedList.length} contacts`);
      }
    });
  }

  async function handleDeleteBatch(batch: ScrapeBatchSummary) {
    const idSet = new Set(batch.leadIds);
    setDeletingBatchKey(batch.key);
    setScrapeError(null);

    try {
      if (isSupabaseConfigured) {
        const res = await deleteLeadsFromSupabase(batch.leadIds);
        if (res.error) {
          setScrapeError(`Failed to delete batch from Supabase: ${res.error}`);
          return;
        }
      }

      const remaining = crmLeads.filter((l) => !idSet.has(l.id));
      setCrmLeads(remaining);
      setSelectedCrmLead((prev) => (prev && idSet.has(prev.id) ? null : prev));
      setCalledIds((prev) => {
        const next = new Set(prev);
        idSet.forEach((id) => next.delete(id));
        return next;
      });
      setStarredIds((prev) => {
        const next = new Set(prev);
        idSet.forEach((id) => next.delete(id));
        return next;
      });
      setLeadTemplateOverrides((prev) => {
        const next = { ...prev };
        idSet.forEach((id) => delete next[id]);
        return next;
      });

      try {
        if (remaining.length > 0) {
          localStorage.setItem("leadflow_crm_leads", JSON.stringify(remaining));
        } else {
          localStorage.removeItem("leadflow_crm_leads");
        }
        const rawSaved = localStorage.getItem("leadflow_saved_leads");
        if (rawSaved) {
          const parsed = JSON.parse(rawSaved) as ScrapedLead[];
          if (Array.isArray(parsed)) {
            const nextSaved = parsed.filter((s) => !idSet.has(s.id));
            if (nextSaved.length > 0) {
              localStorage.setItem("leadflow_saved_leads", JSON.stringify(nextSaved));
            } else {
              localStorage.removeItem("leadflow_saved_leads");
            }
          }
        }
      } catch {}

      if (activeBatchKey === batch.key) {
        setActiveBatchKey(null);
      }
      setConfirmDeleteBatchKey(null);
      flashSync(`Deleted ${batch.count} lead${batch.count === 1 ? "" : "s"}`);
    } finally {
      setDeletingBatchKey(null);
    }
  }

  async function handleResetAllWorkspace() {
    setIsResettingAll(true);
    setScrapeError(null);
    setScrapeNotice(null);

    try {
      if (isSupabaseConfigured) {
        const res = await deleteAllLeadsFromSupabase();
        if (!res.ok) {
          setScrapeError(`Failed to clear saved leads in Supabase: ${res.error || "Unknown error"}`);
          return;
        }
      }

      clearCachedLeadState();
      setCrmLeads([]);
      setSelectedCrmLead(null);
      setCalledIds(new Set());
      setStarredIds(new Set());
      setLeadTemplateOverrides({});
      setActiveBatchKey(null);
      setShowAllLeads(false);
      setConfirmDeleteBatchKey(null);
      setConfirmResetAll(false);
      setCityFilter("all");
      setNicheFilter("all");
      setStatusFilter("all");
      setSearchFilter("");
      setScrapeNotice("Cleared all saved leads, scrape batches, and local cache. Ready for a fresh start.");
      flashSync("Workspace reset");
    } finally {
      setIsResettingAll(false);
    }
  }

  async function handleSignOut() {
    await signOutUser();
    setAuthUser(null);
    setCrmLeads([]);
    router.replace("/login");
    router.refresh();
  }

  const drawerLeadScraped = selectedCrmLead ? crmToScrapedLead(selectedCrmLead) : null;
  const drawerNicheCategory: NicheCategory = selectedCrmLead
    ? classifyNiche(
        selectedCrmLead._category || selectedCrmLead.niche,
        selectedCrmLead.business_name,
        selectedCrmLead.city
      )
    : "other";

  return (
    <div
      ref={containerRef}
      className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#B2B5B8] p-0 sm:p-4 lg:p-6"
    >
      <div className="mx-auto flex min-h-screen w-full max-w-[1460px] flex-col overflow-x-clip rounded-none bg-white text-[#1D1E22] shadow-[0_24px_70px_-15px_rgba(18,22,28,0.22)] sm:min-h-[calc(100vh-3rem)] sm:rounded-[30px] lg:flex-row">
        {/* LEFT SOFT STONE NAVIGATION SIDEBAR + STICKY MOBILE HEADER + SLIDE-OVER DRAWER */}
        <aside className="sticky top-0 z-30 flex w-full shrink-0 flex-col justify-between border-b border-[#ECEEF2]/90 bg-white/90 backdrop-blur-md lg:static lg:z-auto lg:w-[224px] lg:border-r lg:border-b-0 lg:bg-[#F7F8F9] lg:backdrop-blur-none">
          <div>
            <div className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 lg:flex-col lg:items-center lg:px-5 lg:pt-7 lg:pb-6">
              <Link
                href="/"
                prefetch={true}
                className="flex items-center gap-2.5 lg:flex-col lg:gap-1.5"
                title="Back to LeadFlow Overview"
              >
                <span className="flex items-center -space-x-1.5" aria-hidden="true">
                  <span className="h-5 w-5 rounded-full bg-[#F5C954]" />
                  <span className="h-5 w-5 rounded-full bg-[#1D1E22]" />
                </span>
                <span className="text-base font-extrabold tracking-tight text-[#1D1E22]">
                  LeadFlow
                </span>
              </Link>

              <div className="flex items-center gap-2 lg:hidden">
                <Link
                  href="/"
                  prefetch={true}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-[#F7F8F9] px-3 py-1.5 text-xs font-semibold text-[#1D1E22] ring-1 ring-[#E5E7EB]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Dashboard
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-expanded={mobileNavOpen}
                  aria-label="Open navigation menu"
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#E5E7EB] bg-[#F7F8F9] text-[#1D1E22]"
                >
                  <Menu className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Desktop Sidebar Navigation */}
            <nav
              className="hidden lg:flex lg:flex-col lg:items-stretch lg:gap-1.5 lg:py-2"
              aria-label="Scrape navigation"
            >
              <Link
                href="/"
                prefetch={true}
                className="mx-3 flex items-center gap-3 rounded-xl px-4 py-2.5 text-[13px] font-medium text-slate-500 transition hover:bg-[#F0F1F4] hover:text-[#1D1E22]"
              >
                <Home className="h-4 w-4 shrink-0" />
                <span>Overview</span>
              </Link>

              <Link
                href="/scrape"
                prefetch={true}
                className="relative mx-3 flex items-center gap-3 rounded-xl bg-[#ECEEF1] px-4 py-2.5 text-[13px] font-bold text-[#1D1E22]"
              >
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 bottom-1.5 -left-3 w-1 rounded-r-full bg-[#1D1E22]"
                />
                <Compass className="h-4 w-4 shrink-0" />
                <span>WhatsApp QR</span>
              </Link>

              <Link
                href="/call"
                prefetch={true}
                className="mx-3 flex items-center gap-3 rounded-xl px-4 py-2.5 text-[13px] font-medium text-slate-500 transition hover:bg-[#F0F1F4] hover:text-[#1D1E22]"
              >
                <PhoneCall className="h-4 w-4 shrink-0" />
                <span>Cold Calling</span>
              </Link>

              <button
                type="button"
                onClick={() => setIsOfferDrawerOpen(true)}
                className="mx-3 flex cursor-pointer items-center gap-3 rounded-xl px-4 py-2.5 text-left text-[13px] font-medium text-slate-500 transition hover:bg-[#F0F1F4] hover:text-[#1D1E22]"
              >
                <Layers className="h-4 w-4 shrink-0" />
                <span>Category Templates</span>
              </button>

              <button
                type="button"
                onClick={() => setIsKeyModalOpen(true)}
                className="mx-3 flex cursor-pointer items-center gap-3 rounded-xl px-4 py-2.5 text-left text-[13px] font-medium text-slate-500 transition hover:bg-[#F0F1F4] hover:text-[#1D1E22]"
              >
                <Key className="h-4 w-4 shrink-0" />
                <span>API Keys ({totalKeysConfigured + customKeys.length})</span>
              </button>
            </nav>

            {/* Mobile Slide-Over Navigation Drawer */}
            {mobileNavOpen && (
              <div className="fixed inset-0 z-50 flex justify-end lg:hidden">
                <div
                  className="fixed inset-0 bg-[#18191C]/50 backdrop-blur-[2px]"
                  onClick={() => setMobileNavOpen(false)}
                  aria-hidden="true"
                />
                <div
                  data-lenis-prevent
                  className="relative z-10 flex h-[100dvh] w-[86%] max-w-[320px] flex-col justify-between overflow-y-auto bg-[#F7F8F9] p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <span className="flex items-center -space-x-1.5" aria-hidden="true">
                          <span className="h-4 w-4 rounded-full bg-[#F5C954]" />
                          <span className="h-4 w-4 rounded-full bg-[#1D1E22]" />
                        </span>
                        <span className="text-sm font-extrabold tracking-tight text-[#1D1E22]">
                          LeadFlow
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileNavOpen(false)}
                        aria-label="Close navigation menu"
                        className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white text-[#1D1E22] ring-1 ring-[#E5E7EB]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="rounded-2xl bg-white p-3.5 text-xs shadow-2xs ring-1 ring-[#ECEEF2]">
                      <p className="truncate font-bold text-[#1D1E22]">
                        {String(
                          authUser?.user_metadata?.full_name ||
                            initialUser.fullName ||
                            "LeadFlow Agency"
                        )}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-slate-400">
                        {authUser?.email || initialUser.email || "Supabase Sync Active"}
                      </p>
                    </div>

                    <nav className="space-y-1" aria-label="Mobile scrape navigation">
                      <Link
                        href="/"
                        prefetch={true}
                        onClick={() => setMobileNavOpen(false)}
                        className="flex min-h-[44px] items-center gap-2.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-medium text-[#1D1E22] ring-1 ring-[#ECEEF2]"
                      >
                        <Home className="h-4 w-4 shrink-0" />
                        <span>Overview</span>
                      </Link>
                      <Link
                        href="/scrape"
                        prefetch={true}
                        onClick={() => setMobileNavOpen(false)}
                        className="flex min-h-[44px] items-center gap-2.5 rounded-xl bg-[#1D1E22] px-3.5 py-2.5 text-xs font-bold text-white"
                      >
                        <Compass className="h-4 w-4 shrink-0 text-[#F7D774]" />
                        <span>WhatsApp QR</span>
                      </Link>
                      <Link
                        href="/call"
                        prefetch={true}
                        onClick={() => setMobileNavOpen(false)}
                        className="flex min-h-[44px] items-center gap-2.5 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-[#1D1E22] ring-1 ring-[#ECEEF2]"
                      >
                        <PhoneCall className="h-4 w-4 shrink-0" />
                        <span>Cold Calling</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          setIsOfferDrawerOpen(true);
                          setMobileNavOpen(false);
                        }}
                        className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl bg-white px-3.5 py-2.5 text-left text-xs font-medium text-[#1D1E22] ring-1 ring-[#ECEEF2]"
                      >
                        <Layers className="h-4 w-4 shrink-0" />
                        <span>Category Templates</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsKeyModalOpen(true);
                          setMobileNavOpen(false);
                        }}
                        className="flex min-h-[44px] w-full cursor-pointer items-center gap-2.5 rounded-xl bg-white px-3.5 py-2.5 text-left text-xs font-medium text-[#1D1E22] ring-1 ring-[#ECEEF2]"
                      >
                        <Key className="h-4 w-4 shrink-0" />
                        <span>API Keys ({totalKeysConfigured + customKeys.length})</span>
                      </button>
                    </nav>
                  </div>

                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="mt-4 flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1D1E22] py-2.5 text-xs font-bold text-white"
                  >
                    <LogOut className="h-3.5 w-3.5 text-[#F7D774]" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="hidden lg:flex flex-col gap-2 px-5 pb-6 pt-4">
            <div className="rounded-2xl bg-white p-3.5 text-xs shadow-xs">
              <p className="truncate font-bold text-[#1D1E22]">
                {String(
                  authUser?.user_metadata?.full_name ||
                    initialUser.fullName ||
                    authUser?.email ||
                    initialUser.email ||
                    "LeadFlow Workspace"
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Supabase Sync Active
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#222428] py-2.5 text-xs font-semibold text-white transition hover:bg-[#141518]"
            >
              <LogOut className="h-3.5 w-3.5 text-[#F7D774]" />
              Sign Out
            </button>
          </div>
        </aside>

        {/* MAIN SCRAPE WORKSPACE */}
        <main className="flex min-w-0 flex-1 flex-col gap-5 bg-white p-4 sm:gap-6 sm:p-6 lg:p-8">
          {/* Header */}
          <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-[#1D1E22] sm:text-[26px]">
                Scrape New Leads
              </h1>
              <p className="mt-0.5 text-xs font-medium text-slate-400">
                {crmLeads.length} leads synced · {batches.length} past scrape batches · Auto Smart QR rules enabled
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void hydrateFromSupabase(true)}
                disabled={isSyncing}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[#F3F4F6] px-3.5 text-xs font-semibold text-[#1D1E22] transition hover:bg-[#E7E9EE] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} />
                <span>{syncBadgeText || (isSyncing ? "Syncing..." : "Refresh Supabase")}</span>
              </button>

              {visibleLeads.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleExportVisibleVcf("apple")}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[#F7D774] px-3.5 text-xs font-bold text-[#1D1E22] transition hover:brightness-95"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export .vcf ({visibleLeads.length})
                </button>
              )}

              <Link
                href="/"
                prefetch={true}
                className="hidden lg:inline-flex h-9 items-center gap-1.5 rounded-full bg-[#1D1E22] px-4 text-xs font-semibold text-white transition hover:bg-[#2F3137]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Dashboard
              </Link>
            </div>
          </header>

          {/* Status Notices */}
          {scrapeError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              <span>{scrapeError}</span>
              {conflictJobId && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await fetch(`/api/scrape?jobId=${encodeURIComponent(conflictJobId)}`, {
                        method: "DELETE",
                      });
                    } catch {}
                    setConflictJobId(null);
                    setScrapeError(null);
                    setScrapeNotice("Cleared previous scrape lock. You can run your scrape now.");
                  }}
                  className="cursor-pointer rounded-full bg-rose-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-rose-800"
                >
                  Cancel Stuck Job &amp; Clear Lock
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
                className="cursor-pointer rounded-full px-2 py-0.5 text-[11px] hover:bg-white/60"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* TOP SPLIT: SCRAPER FORM + SCRAPE HISTORY */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Scraper Form Card */}
            <form
              onSubmit={handleRunScraper}
              className="scrape-card lg:col-span-7 flex flex-col justify-between gap-4 rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-4 shadow-2xs sm:rounded-[22px] sm:p-5"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#1D1E22]">New Google Maps Scrape</h2>
                  <span className="rounded-full bg-[#CEDCEB] px-2.5 py-0.5 text-[10px] font-bold text-[#1D1E22]">
                    Deduplicates automatically
                  </span>
                </div>

                {/* Category / Niche Selector Pills */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Business Niche / Category
                  </span>
                  <div className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 whitespace-nowrap sm:flex-wrap">
                    <button
                      type="button"
                      onClick={() => setNichePreset("all")}
                      className={`shrink-0 cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                        nichePreset === "all"
                          ? "bg-[#1D1E22] text-white"
                          : "bg-white text-slate-600 ring-1 ring-[#E5E7EB] hover:text-[#1D1E22]"
                      }`}
                    >
                      Auto-Detect
                    </button>
                    {NICHE_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setNichePreset(cat.id)}
                        className={`shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                          nichePreset === cat.id
                            ? "border-[#1D1E22] bg-[#1D1E22] text-white"
                            : `${cat.badgeClass} opacity-90 hover:opacity-100`
                        }`}
                      >
                        {cat.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Query + City + Result Limit */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-5 space-y-1">
                    <label htmlFor="scrape-query" className="block text-xs font-semibold text-[#1D1E22]">
                      Niche / Search Term
                    </label>
                    <input
                      id="scrape-query"
                      type="text"
                      value={queryText}
                      onChange={(e) => setQueryText(e.target.value)}
                      placeholder="e.g. clothing stores, cafes..."
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-base font-medium text-[#1D1E22] placeholder-slate-400 outline-none focus:border-[#1D1E22] sm:text-xs"
                    />
                  </div>

                  <div className="sm:col-span-4 space-y-1">
                    <label htmlFor="scrape-city" className="block text-xs font-semibold text-[#1D1E22]">
                      City / Area
                    </label>
                    <input
                      id="scrape-city"
                      type="text"
                      value={cityInput}
                      onChange={(e) => setCityInput(e.target.value)}
                      placeholder="e.g. Jaipur"
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-base font-medium text-[#1D1E22] placeholder-slate-400 outline-none focus:border-[#1D1E22] sm:text-xs"
                    />
                  </div>

                  <div className="sm:col-span-3 space-y-1">
                    <label htmlFor="scrape-limit" className="block text-xs font-semibold text-[#1D1E22]">
                      Max Leads (1–500)
                    </label>
                    <input
                      id="scrape-limit"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={maxResultsDraft}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/[^0-9]/g, "");
                        setMaxResultsDraft(digits);
                        const parsed = parseInt(digits, 10);
                        if (!digits) {
                          setMaxClampHint(null);
                          return;
                        }
                        if (parsed > 500) {
                          setMaxClampHint("Max is 500 — will clamp to 500.");
                        } else {
                          setMaxClampHint(null);
                        }
                      }}
                      onBlur={() => commitMaxResultsDraft(maxResultsDraft)}
                      placeholder="20"
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 font-mono text-base font-bold tabular-nums text-[#1D1E22] outline-none focus:border-[#1D1E22] sm:text-xs"
                    />
                    {maxClampHint ? (
                      <p className="text-[11px] font-semibold text-[#78350F]">{maxClampHint}</p>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Est. ~${estimateScrapeCostUsd(Number(maxResultsDraft) || 20).toFixed(2)} Apify credit (actual billed may vary)
                      </p>
                    )}
                  </div>
                </div>

                {/* Quality Filters (Website + Rating + Reviews) */}
                <div className="space-y-2 border-t border-[#ECEEF2] pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-medium text-slate-500">
                    <span>
                      Filters new scrapes &amp; leads below live ·{" "}
                      <strong className="font-bold text-[#1D1E22]">{visibleLeads.length} matching</strong>
                    </span>
                    {minReviews > 0 && (
                      <span className="text-[#78350F]">
                        Over-fetches 2× to fill review count
                      </span>
                    )}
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
                              ? "bg-[#1D1E22] text-white shadow-2xs"
                              : "text-slate-600 hover:text-[#1D1E22]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <label
                      htmlFor="scrape-min-stars"
                      className="block text-[11px] font-bold uppercase tracking-wider text-slate-400"
                    >
                      Min Rating
                    </label>
                    <select
                      id="scrape-min-stars"
                      value={minStars}
                      onChange={(e) => setMinStars(e.target.value as ScrapeMinStars)}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-base font-semibold text-[#1D1E22] outline-none focus:border-[#1D1E22] sm:text-xs"
                    >
                      <option value="any">Any rating</option>
                      <option value="three">3.0★ &amp; up</option>
                      <option value="threeAndHalf">3.5★ &amp; up</option>
                      <option value="four">4.0★ &amp; up</option>
                      <option value="fourAndHalf">4.5★ &amp; up</option>
                    </select>
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <label
                      htmlFor="scrape-min-reviews"
                      className="block text-[11px] font-bold uppercase tracking-wider text-slate-400"
                    >
                      Min Reviews
                    </label>
                    <select
                      id="scrape-min-reviews"
                      value={minReviews}
                      onChange={(e) => setMinReviews(Number(e.target.value) || 0)}
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-base font-semibold text-[#1D1E22] outline-none focus:border-[#1D1E22] sm:text-xs"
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
                      onClick={() => {
                        setMaxResultsDraft(String(num));
                        setMaxClampHint(null);
                      }}
                      className={`cursor-pointer rounded-full px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                        Number(maxResultsDraft) === num
                          ? "bg-[#1D1E22] text-white"
                          : "bg-white text-slate-600 ring-1 ring-[#E5E7EB] hover:text-[#1D1E22]"
                      }`}
                    >
                      {num}
                    </button>
                  ))}
                  <label className="ml-1 inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-[#E5E7EB]">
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
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={isScraping || (!queryText.trim() && !cityInput.trim())}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#222428] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#141518] disabled:opacity-45"
                  >
                    <Compass className={`h-3.5 w-3.5 text-[#F7D774] ${isScraping ? "animate-spin" : ""}`} />
                    {isScraping ? scrapePhase || "Polling actor run..." : "Run Scrape & Save"}
                  </button>
                </div>
              </div>
            </form>

            {/* Scrape History Card */}
            <div className="scrape-card lg:col-span-5 flex flex-col rounded-2xl border border-[#ECEEF2] bg-white p-4 shadow-2xs sm:rounded-[22px] sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#1D1E22]" />
                  <h2 className="text-sm font-bold text-[#1D1E22]">Scrape History</h2>
                </div>
                {batches.length > 0 && (
                  <div className="inline-flex rounded-full bg-[#F3F4F6] p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllLeads(false);
                        setActiveBatchKey(batches[0]?.key ?? null);
                      }}
                      className={`cursor-pointer rounded-full px-2.5 py-1 transition ${
                        !showAllLeads
                          ? "bg-[#1D1E22] text-white"
                          : "text-slate-600 hover:text-[#1D1E22]"
                      }`}
                    >
                      Latest Batch
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllLeads(true);
                        setActiveBatchKey(null);
                      }}
                      className={`cursor-pointer rounded-full px-2.5 py-1 transition ${
                        showAllLeads
                          ? "bg-[#1D1E22] text-white"
                          : "text-slate-600 hover:text-[#1D1E22]"
                      }`}
                    >
                      All Leads ({crmLeads.length})
                    </button>
                  </div>
                )}
              </div>

              {batches.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-2xl bg-[#FAFBFB] p-6 text-center">
                  <CalendarClock className="mb-2 h-6 w-6 text-slate-300" />
                  <p className="text-xs font-semibold text-[#1D1E22]">No scrape batches yet</p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Run your first scrape on the left to build your batch history.
                  </p>
                </div>
              ) : (
                <div
                  data-lenis-prevent
                  className="max-h-[250px] space-y-2 overflow-y-auto pr-1"
                >
                  {batches.map((b, idx) => {
                    const selected = !showAllLeads && activeBatch?.key === b.key;
                    const confirming = confirmDeleteBatchKey === b.key;
                    const deleting = deletingBatchKey === b.key;
                    const meta = getNicheMeta(b.nicheCategory);
                    const dateText =
                      isMounted && b.timestamp
                        ? new Date(b.timestamp).toLocaleString(undefined, {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "Synced";

                    return (
                      <div
                        key={b.key}
                        className={`flex items-center justify-between gap-2 rounded-2xl border p-2.5 transition ${
                          selected
                            ? "border-[#1D1E22] bg-[#FAF4E6]"
                            : "border-[#ECEEF2] bg-[#FAFBFB] hover:bg-white"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setShowAllLeads(false);
                            setActiveBatchKey(b.key);
                            setConfirmDeleteBatchKey(null);
                          }}
                          className="min-w-0 flex-1 cursor-pointer text-left"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-bold text-[#1D1E22]">
                              {b.city}
                            </span>
                            {idx === 0 && (
                              <span className="rounded-full bg-[#1D1E22] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#F7D774]">
                                Latest
                              </span>
                            )}
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                            >
                              {b.nicheLabel}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10px] font-medium text-slate-400">{dateText}</p>
                        </button>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="rounded-full bg-white px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums text-[#1D1E22] ring-1 ring-[#E5E7EB]">
                            {b.count}
                          </span>

                          {confirming ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deleting}
                                onClick={() => handleDeleteBatch(b)}
                                className="cursor-pointer rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                              >
                                {deleting ? "..." : "Delete"}
                              </button>
                              <button
                                type="button"
                                disabled={deleting}
                                onClick={() => setConfirmDeleteBatchKey(null)}
                                aria-label="Cancel delete"
                                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-white text-slate-500 ring-1 ring-[#E5E7EB] hover:text-[#1D1E22]"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBatchKey(b.key)}
                              title="Delete scrape batch"
                              aria-label={`Delete batch ${b.city} ${b.nicheLabel}`}
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-white text-slate-400 ring-1 ring-[#E5E7EB] transition hover:bg-rose-50 hover:text-rose-600 hover:ring-rose-200"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Reset / Delete All Saved Leads & Batches */}
              {crmLeads.length > 0 && (
                <div className="mt-3 border-t border-[#ECEEF2] pt-3">
                  {confirmResetAll ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3 py-2.5">
                      <p className="text-[11px] font-semibold text-rose-800">
                        Delete all {crmLeads.length} saved leads &amp; {batches.length} batches? Agency settings stay intact.
                      </p>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isResettingAll}
                          onClick={handleResetAllWorkspace}
                          className="cursor-pointer rounded-full bg-rose-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                        >
                          {isResettingAll ? "Clearing..." : "Yes, Delete All"}
                        </button>
                        <button
                          type="button"
                          disabled={isResettingAll}
                          onClick={() => setConfirmResetAll(false)}
                          className="cursor-pointer rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-[#E5E7EB] hover:text-[#1D1E22]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-slate-400">
                        Start fresh (keeps Agency &amp; QR settings)
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmResetAll(true)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#FAFBFB] px-3 py-1 text-[11px] font-semibold text-rose-600 ring-1 ring-rose-200 transition hover:bg-rose-50"
                      >
                        <Trash2 className="h-3 w-3" />
                        Reset All Leads &amp; Batches
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* FILTER, SORT & OUTREACH WORKSPACE */}
          <section className="space-y-3.5 rounded-2xl border border-[#ECEEF2] bg-white p-4 shadow-2xs sm:rounded-[22px] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-base font-bold text-[#1D1E22]">
                  {activeBatch
                    ? `${isViewingLatestBatch ? "Latest Batch" : "Batch"}: ${activeBatch.city} · ${activeBatch.nicheLabel}`
                    : "All Scraped & Synced Leads"}
                </h2>
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-400">
                  {visibleLeads.length} shown
                </span>
                {activeBatch && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllLeads(true);
                      setActiveBatchKey(null);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11px] font-bold text-[#1D1E22] transition hover:bg-[#E7E9EE]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Show All ({crmLeads.length})
                  </button>
                )}
                {showAllLeads && batches.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAllLeads(false);
                      setActiveBatchKey(batches[0].key);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#FAF4E6] px-2.5 py-1 text-[11px] font-bold text-[#78350F] ring-1 ring-[#F7D774] transition hover:brightness-95"
                  >
                    Isolate Latest Batch ({batches[0].count})
                  </button>
                )}
                {visibleLeads.length > 0 && (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleExportVisibleVcf("apple")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F7D774] px-2.5 py-1 text-[11px] font-bold text-[#1D1E22] transition hover:brightness-95"
                      title="Export visible batch/filtered leads as Apple iOS .vcf"
                    >
                      <Download className="h-3 w-3" />
                      Apple .vcf ({visibleLeads.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportVisibleVcf("android")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#FAFBFB] px-2.5 py-1 text-[11px] font-semibold text-[#1D1E22] ring-1 ring-[#E5E7EB] transition hover:bg-[#F3F4F6]"
                      title="Export visible batch/filtered leads as Android .vcf"
                    >
                      Android .vcf
                    </button>
                  </div>
                )}
              </div>

              <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
                <div className="flex w-full items-center gap-2 sm:w-auto">
                  <div className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchFilter}
                      onChange={(e) => setSearchFilter(e.target.value)}
                      placeholder="Search #serial, name, phone..."
                      aria-label="Search leads by serial number, business name, city, or phone"
                      className="min-h-[38px] w-full rounded-full bg-[#F3F4F6] py-1.5 pr-8 pl-8 text-base font-medium text-[#1D1E22] placeholder-slate-400 outline-none focus:ring-1 focus:ring-[#1D1E22]/25 sm:text-xs"
                    />
                    {searchFilter && (
                      <button
                        type="button"
                        onClick={() => setSearchFilter("")}
                        aria-label="Clear search"
                        className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-slate-400 hover:bg-white hover:text-[#1D1E22]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowWorkspaceFilters((v) => !v)}
                    className={`inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition sm:hidden ${
                      showWorkspaceFilters ||
                      cityFilter !== "all" ||
                      nicheFilter !== "all" ||
                      statusFilter !== "all"
                        ? "bg-[#1D1E22] text-white"
                        : "bg-[#F3F4F6] text-[#1D1E22]"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Filters
                  </button>
                </div>

                <div
                  className={`${
                    showWorkspaceFilters ? "grid" : "hidden"
                  } grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center`}
                >
                  <select
                    value={cityFilter}
                    onChange={(e) => setCityFilter(e.target.value)}
                    className="min-h-[36px] w-full rounded-full bg-[#F3F4F6] px-3 py-1.5 text-base font-semibold text-[#1D1E22] outline-none sm:min-h-0 sm:w-auto sm:text-xs"
                    aria-label="Filter by city"
                  >
                    <option value="all">All Cities ({uniqueCities.length})</option>
                    {uniqueCities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>

                  <select
                    value={nicheFilter}
                    onChange={(e) => setNicheFilter(e.target.value as NicheFilter)}
                    className="min-h-[36px] w-full rounded-full bg-[#F3F4F6] px-3 py-1.5 text-base font-semibold text-[#1D1E22] outline-none sm:min-h-0 sm:w-auto sm:text-xs"
                    aria-label="Filter by niche"
                  >
                    <option value="all">All Niches</option>
                    {NICHE_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as ScrapeStatusFilter)}
                    className="min-h-[36px] w-full rounded-full bg-[#F3F4F6] px-3 py-1.5 text-base font-semibold text-[#1D1E22] outline-none sm:min-h-0 sm:w-auto sm:text-xs"
                    aria-label="Filter by outreach status"
                  >
                    <option value="all">All Statuses</option>
                    <option value="pending">Pending</option>
                    <option value="msg_sent">Msg Sent</option>
                    <option value="followup_due">48h Follow-Up Due</option>
                    <option value="replied">Replied</option>
                    <option value="demo_sent">Demo Sent</option>
                    <option value="delivered">Delivered</option>
                  </select>

                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as ScrapeSortField)}
                    className="min-h-[36px] w-full rounded-full bg-[#CEDCEB]/65 px-3 py-1.5 text-base font-bold text-[#1D1E22] outline-none sm:min-h-0 sm:w-auto sm:text-xs"
                    aria-label="Sort leads"
                  >
                    <option value="newest">Sort: Newest</option>
                    <option value="business_name">Sort: Business Name</option>
                    <option value="city">Sort: City</option>
                    <option value="niche">Sort: Niche</option>
                  </select>
                </div>
              </div>
            </div>

            {visibleLeads.length === 0 ? (
              <div className="rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-10 text-center shadow-2xs">
                <p className="text-sm font-semibold text-[#1D1E22]">No leads match your filters</p>
                <p className="mt-1 text-xs text-slate-500">
                  Run a scrape above or reset your batch/city/niche filters.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {visibleLeads.map(({ crm, scraped, nicheCategory, opportunity, serialNumber }) => {
                  const nicheMeta = getNicheMeta(nicheCategory);
                  const override = leadTemplateOverrides[crm.id];
                  const rowOutreach = buildLeadOutreachMessage(scraped, offerConfig, {
                    nicheOverride: nicheCategory,
                    city: crm.city || "",
                    templateOverride: override,
                  });
                  const isCalled = calledIds.has(crm.id);
                  const telUrl = buildTelUrl(scraped.phone, scraped.whatsappPhone);
                  const serialCode = `#${String(serialNumber).padStart(2, "0")}`;
                  const serialName = buildSequentialContactName(
                    crm.business_name,
                    crm.city || "Local",
                    serialNumber
                  );

                  return (
                    <div
                      key={crm.id}
                      onClick={() => {
                        setOpenDrawerInOverride(false);
                        setSelectedCrmLead(crm);
                      }}
                      className="flex cursor-pointer flex-col gap-3 rounded-2xl border border-[#ECEEF2] bg-white p-3.5 shadow-[0_1px_3px_rgba(18,22,28,0.03)] transition hover:border-[#D5D9E0] hover:bg-[#FAFBFB] sm:flex-row sm:items-center sm:justify-between sm:px-4"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                        <div
                          className="mt-0.5 flex h-9 min-w-[38px] shrink-0 items-center justify-center rounded-full bg-[#CEDCEB] px-1.5 font-mono text-xs font-bold tabular-nums text-[#1D1E22] sm:mt-0"
                          title={serialName}
                        >
                          {serialCode}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[#1D1E22]">
                            {crm.business_name}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${nicheMeta.badgeClass}`}
                            >
                              {nicheMeta.shortLabel}
                            </span>
                            <span className="shrink-0 rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              {crm.city || "Local"}
                            </span>
                            {override && (
                              <span className="shrink-0 rounded-full bg-[#F7D774] px-2 py-0.5 text-[10px] font-bold text-[#1D1E22]">
                                Override
                              </span>
                            )}
                            {opportunity.needsReviewQr && (
                              <span className="shrink-0 rounded-full bg-[#FAF4E6] px-2 py-0.5 text-[10px] font-semibold text-[#78350F]">
                                Needs Review QR
                              </span>
                            )}
                            {typeof scraped.rating === "number" && (() => {
                              const rev = formatReviewCount(scraped.reviewsCount);
                              return (
                                <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap font-mono text-[11px] font-semibold tabular-nums text-amber-600">
                                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                  {scraped.rating.toFixed(1)}
                                  {rev && <span className="text-slate-400">({rev})</span>}
                                </span>
                              );
                            })()}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">
                            {rowOutreach.indicatorLabel}
                          </p>
                        </div>
                      </div>

                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex flex-col gap-2 pt-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:pt-0"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-[#1D1E22]">
                              <span>{scraped.phone}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(scraped.phone).catch(() => {});
                                  setCopiedId(crm.id);
                                  setTimeout(() => setCopiedId(null), 1200);
                                }}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-[#F3F4F6] hover:text-[#1D1E22]"
                                title="Copy phone"
                              >
                                {copiedId === crm.id ? (
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>

                            <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto sm:flex-wrap">
                              {ROW_STAGES.map((stage) => {
                                const active = Boolean(crm[stage.key]);
                                return (
                                  <button
                                    key={stage.key}
                                    type="button"
                                    onClick={() => handleToggleStage(scraped, stage.key)}
                                    className={`shrink-0 cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                                      active
                                        ? stage.activeCls
                                        : "bg-[#F3F4F6] text-slate-500 hover:bg-[#E7E9EE]"
                                    }`}
                                  >
                                    {stage.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-1.5">
                            <a
                              href={telUrl}
                              onClick={() => handleDirectCall(scraped)}
                              className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition sm:min-h-0 sm:text-[11px] ${
                                isCalled
                                  ? "bg-[#E9F7EF] text-[#14532D]"
                                  : "bg-[#F3F4F6] text-[#1D1E22] hover:bg-[#E7E9EE]"
                              }`}
                            >
                              <PhoneCall className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              {isCalled ? "Called" : "Call"}
                            </a>

                            <button
                              type="button"
                              onClick={() => handleSendWhatsApp(scraped, "desktop")}
                              className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold transition active:scale-95 sm:min-h-0 sm:px-3.5 sm:text-[11px] ${
                                crm.msg_sent
                                  ? "bg-[#E9F7EF] text-[#14532D]"
                                  : "bg-[#1D1E22] text-white hover:bg-[#141518]"
                              }`}
                              title={crm.msg_sent ? "Open WhatsApp again" : "Open WhatsApp & mark Sent"}
                              aria-label={crm.msg_sent ? "Sent via WhatsApp" : "Send WhatsApp message"}
                            >
                              <ExternalLink className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
                              <span>{crm.msg_sent ? "Sent" : "WhatsApp"}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setOpenDrawerInOverride(true);
                                setSelectedCrmLead(crm);
                              }}
                              className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition sm:min-h-0 sm:text-[11px] ${
                                override
                                  ? "bg-[#F7D774] text-[#1D1E22]"
                                  : "bg-[#F3F4F6] text-slate-600 hover:bg-[#E7E9EE] hover:text-[#1D1E22]"
                              }`}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              {override ? "Overridden" : "Override"}
                            </button>
                          </div>
                        </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>

      {/* SHARED LEAD DRAWER (Lazy loaded only when opened) */}
      {Boolean(selectedCrmLead) && (
        <LeadDrawer
          key={`${selectedCrmLead?.id ?? "none"}-${openDrawerInOverride ? "ovr" : "auto"}`}
          lead={drawerLeadScraped}
          serialName={
            selectedCrmLead
              ? buildSequentialContactName(
                  selectedCrmLead.business_name,
                  selectedCrmLead.city || "Local",
                  visibleLeads.find((v) => v.crm.id === selectedCrmLead.id)?.serialNumber ?? 1
                )
              : ""
          }
          nicheCategory={drawerNicheCategory}
          crmLead={selectedCrmLead ?? undefined}
          location={selectedCrmLead?.city || ""}
          offerConfig={offerConfig}
          templateOverride={selectedCrmLead ? leadTemplateOverrides[selectedCrmLead.id] : undefined}
          initialOverrideOpen={openDrawerInOverride}
          defaultScriptStage={
            offerConfig.activeCategoryMessageMode === "cold" ? "cold" : "initial"
          }
          isStarred={selectedCrmLead ? starredIds.has(selectedCrmLead.id) : false}
          isCalled={selectedCrmLead ? calledIds.has(selectedCrmLead.id) : false}
          isFollowUpDueLead={selectedCrmLead ? isFollowUpDue(selectedCrmLead, nowMs) : false}
          onToggleStar={(id) =>
            setStarredIds((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })
          }
          onDirectCall={handleDirectCall}
          onSetTemplateOverride={(leadId, nextOverride) => {
            setLeadTemplateOverrides((prev) => {
              const copy = { ...prev };
              if (!nextOverride) delete copy[leadId];
              else copy[leadId] = nextOverride;
              return copy;
            });
          }}
          onClose={() => {
            setSelectedCrmLead(null);
            setOpenDrawerInOverride(false);
          }}
          onToggleStage={handleToggleStage}
          onSaveNotes={handleSaveNotes}
          onSendWhatsApp={handleSendWhatsApp}
          onSendQuote={handleSendQuote}
        />
      )}

      {isOfferDrawerOpen && (
        <OfferSettingsDrawer
          open={isOfferDrawerOpen}
          onClose={() => setIsOfferDrawerOpen(false)}
          config={offerConfig}
          dailyLimit={dailyLimit}
          batchSize={batchSize}
          onChange={(next) => {
            setOfferConfig(next);
            saveOfferSettings(next);
            return saveAgencySettingsToSupabase(next, dailyLimit, batchSize).then((r) => {
              if (r.ok) flashSync("Saved rules");
              return r.ok;
            });
          }}
          onBatchSettingsChange={(nextDaily, nextBatch) => {
            setDailyLimit(nextDaily);
            setBatchSize(nextBatch);
            saveAgencySettingsToSupabase(offerConfig, nextDaily, nextBatch).then((r) => {
              if (r.ok) flashSync("Saved limits");
            });
          }}
        />
      )}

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
            localStorage.setItem("leadflow_apify_keys", JSON.stringify(next));
          }}
          keySummaries={keySummaries}
          isRefreshingKeys={isRefreshingKeys}
          onRefreshKeys={() => {
            setIsRefreshingKeys(true);
            fetch("/api/keys", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "audit",
                customTokens: customKeys,
                refresh: true,
              }),
            })
              .then((res) => (res.ok ? res.json() : null))
              .then((data: { totalConfigured?: number; keys?: ApifyKeySummary[] } | null) => {
                if (data && typeof data.totalConfigured === "number") {
                  setTotalKeysConfigured(Math.max(1, data.totalConfigured));
                }
                if (data && Array.isArray(data.keys)) {
                  setKeySummaries(data.keys);
                }
              })
              .catch(() => {})
              .finally(() => setIsRefreshingKeys(false));
          }}
        />
      )}
    </div>
  );
}
