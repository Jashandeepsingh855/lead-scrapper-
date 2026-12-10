"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import gsap from "gsap";
import {
  BarChart3,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  HelpCircle,
  Home,
  IndianRupee,
  Key,
  Layers,
  ListChecks,
  LogOut,
  Menu,
  MessageSquare,
  MoreHorizontal,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Smartphone,
  Star,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from "lucide-react";
import type { ScrapedLead, ScrapeResponseBody, VcfPlatform } from "@/lib/types";
import type { CRMCheckField, CRMLead, CRMStatusFilter } from "@/lib/crm-types";
import type { ApifyKeySummary } from "@/lib/apify";
import {
  buildSequentialContactName,
  downloadVcf,
  extractLocationFromQuery,
} from "@/lib/vcf";
import {
  buildTelUrl,
  openWhatsAppChat,
  openWhatsAppUrl,
} from "@/lib/whatsapp";
import {
  buildLeadOutreachMessage,
  classifyNiche,
  computeOpportunity,
  computeWinRateAnalytics,
  deduplicateScrapedLeads,
  DEFAULT_OFFER_CONFIG,
  getNicheMeta,
  isFollowUpDue,
  loadOfferSettings,
  NICHE_CATEGORIES,
  resolveLeadOutreach,
  saveOfferSettings,
  upsertNoteTag,
  type LeadTemplateOverride,
  type NicheCategory,
  type NicheFilter,
  type OfferSettingsConfig,
} from "@/lib/offers";
import {
  buildLeadNotes,
  clearCachedLeadState,
  exportCSV,
  filterByStatus,
  formatReviewCount,
  isClientBooted,
  markClientBooted,
  readCachedJson,
  scrapedToCRM,
  sortByLastUpdated,
} from "@/lib/crm";
import {
  deleteAllLeadsFromSupabase,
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
import FocusOutreachCard from "@/components/FocusOutreachCard";

const CRMTable = dynamic(() => import("@/components/CRMTable"), { ssr: false });
const LeadDrawer = dynamic(() => import("@/components/LeadDrawer"), { ssr: false });
const OfferSettingsDrawer = dynamic(() => import("@/components/OfferSettingsDrawer"), {
  ssr: false,
});
const ScrapeModal = dynamic(
  () => import("@/components/DashboardModals").then((m) => m.ScrapeModal),
  { ssr: false }
);
const KeyPoolModal = dynamic(
  () => import("@/components/DashboardModals").then((m) => m.KeyPoolModal),
  { ssr: false }
);
const AndroidGuideModal = dynamic(
  () => import("@/components/DashboardModals").then((m) => m.AndroidGuideModal),
  { ssr: false }
);

const DEFAULT_PITCH_TEMPLATE = `Hi {business_name} team! Came across your listing in {location} on Google Maps. Quick question — are you looking to bring in more local customers this month?`;

type NavView = "overview" | "pipeline" | "analytics" | "settings";
type Timeframe = "TODAY" | "7D" | "ALL";
type OverviewFilter =
  | "all"
  | "pending"
  | "msg_sent"
  | "followup_due"
  | "replied"
  | "demo_sent"
  | "delivered"
  | "starred";

const ROW_STAGE_PILLS: { key: CRMCheckField; label: string; activeCls: string }[] = [
  { key: "msg_sent", label: "Msg Sent", activeCls: "bg-[#F1EEFC] text-[#3B2E7E]" },
  { key: "replied", label: "Replied", activeCls: "bg-[#E9F7EF] text-[#14532D]" },
  { key: "demo_sent", label: "Demo", activeCls: "bg-[#FAF4E6] text-[#78350F]" },
  { key: "delivered", label: "Delivered", activeCls: "bg-[#18191C] text-white" },
];

export interface AuthenticatedShellUser {
  id: string;
  email?: string;
  fullName?: string;
}

export default function LeadDashboardClient({
  initialUser,
}: {
  initialUser: AuthenticatedShellUser;
}) {
  const router = useRouter();
  // Navigation & UI Modals
  const [navView, setNavView] = useState<NavView>("overview");
  const [isScrapeModalOpen, setIsScrapeModalOpen] = useState(false);
  const [isOfferDrawerOpen, setIsOfferDrawerOpen] = useState(false);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [showAndroidGuide, setShowAndroidGuide] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showQueueFilters, setShowQueueFilters] = useState(false);
  const [selectedLead, setSelectedLead] = useState<ScrapedLead | null>(null);
  const [showSearchInput, setShowSearchInput] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Supabase Auth State
  const [authUser, setAuthUser] = useState<SupabaseAuthUser | null>(null);

  // Scraper, Offer & Pitch State (0ms cache-first on client route transitions)
  const [searchQuery, setSearchQuery] = useState(() =>
    isClientBooted() && typeof window !== "undefined"
      ? localStorage.getItem("leadflow_last_query") || ""
      : ""
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    isClientBooted() ? readCachedJson<string[]>("leadflow_recent_searches", []) : []
  );
  const [selectedScrapeNiche, setSelectedScrapeNiche] = useState<NicheFilter>("all");
  const [maxResults, setMaxResults] = useState<number>(20);
  const [locationOverride, setLocationOverride] = useState<string>("");
  const [pitchTemplate, setPitchTemplate] = useState<string>(() => {
    if (!isClientBooted() || typeof window === "undefined") return DEFAULT_PITCH_TEMPLATE;
    const saved = localStorage.getItem("leadflow_pitch_template");
    return saved && saved.trim() && !saved.includes("Came across your place on Google Maps")
      ? saved
      : DEFAULT_PITCH_TEMPLATE;
  });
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
  const [leads, setLeads] = useState<ScrapedLead[]>(() =>
    isClientBooted() ? readCachedJson<ScrapedLead[]>("leadflow_saved_leads", []) : []
  );
  const [scrapeStats, setScrapeStats] = useState<{ totalRaw: number; filteredOut: number } | null>(
    () =>
      isClientBooted()
        ? readCachedJson<{ totalRaw: number; filteredOut: number } | null>(
            "leadflow_saved_stats",
            null
          )
        : null
  );
  const [isScraping, setIsScraping] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Key Pool State
  const [customKeys, setCustomKeys] = useState<string[]>(() =>
    isClientBooted() ? readCachedJson<string[]>("leadflow_apify_keys", []) : []
  );
  const [keyInputText, setKeyInputText] = useState("");
  const [keyValidationStatus, setKeyValidationStatus] = useState<string | null>(null);
  const [isValidatingKey, setIsValidatingKey] = useState(false);
  const [keySummaries, setKeySummaries] = useState<ApifyKeySummary[]>([]);
  const [isRefreshingKeys, setIsRefreshingKeys] = useState(false);
  const [activeKeyInfo, setActiveKeyInfo] = useState<{
    index: number;
    masked: string;
    total: number;
    keyRotated?: boolean;
    rotationMessage?: string;
  } | null>(null);

  // CRM & Supabase Sync State
  const [crmLeads, setCrmLeads] = useState<CRMLead[]>(() =>
    isClientBooted()
      ? getCachedMemoryLeads() ?? readCachedJson<CRMLead[]>("leadflow_crm_leads", [])
      : []
  );
  const [crmCityFilter, setCrmCityFilter] = useState<string>("all");
  const [crmStatusFilter, setCrmStatusFilter] = useState<CRMStatusFilter>("all");
  const [crmSearch, setCrmSearch] = useState<string>("");
  const [crmSortMode, setCrmSortMode] = useState<"recent" | "progress">("recent");
  const [isSyncingDb, setIsSyncingDb] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncPulse, setSyncPulse] = useState(false);

  // Overview Interactions & Persistence
  const [timeframe, setTimeframe] = useState<Timeframe>("TODAY");
  const [tableFilter, setTableFilter] = useState("");
  const [overviewCityFilter, setOverviewCityFilter] = useState<string>("all");
  const [overviewFilter, setOverviewFilter] = useState<OverviewFilter>("all");
  const [nicheFilter, setNicheFilter] = useState<NicheFilter>("all");
  const [sortByOpportunity, setSortByOpportunity] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const LEADS_PER_PAGE = 10;
  const [queueViewMode, setQueueViewMode] = useState<"focus" | "list">(() =>
    isClientBooted() && typeof window !== "undefined" && window.innerWidth < 768 ? "focus" : "list"
  );
  const [focusSkippedIds, setFocusSkippedIds] = useState<Set<string>>(new Set());
  const [focusUndoStack, setFocusUndoStack] = useState<
    Array<
      | { type: "skip"; leadId: string }
      | { type: "sent"; leadId: string; prevCrm?: CRMLead; prevOpened: boolean }
    >
  >([]);
  const [focusCopiedId, setFocusCopiedId] = useState<string | null>(null);
  const [scrapeToast, setScrapeToast] = useState<string | null>(null);
  const [openedIds, setOpenedIds] = useState<Set<string>>(() =>
    isClientBooted() ? new Set(readCachedJson<string[]>("leadflow_opened_ids", [])) : new Set()
  );
  const [calledIds, setCalledIds] = useState<Set<string>>(() =>
    isClientBooted() ? new Set(readCachedJson<string[]>("leadflow_called_ids", [])) : new Set()
  );
  const [starredIds, setStarredIds] = useState<Set<string>>(() =>
    isClientBooted() ? new Set(readCachedJson<string[]>("leadflow_starred_ids", [])) : new Set()
  );
  const [leadNicheOverrides, setLeadNicheOverrides] = useState<Record<string, NicheCategory>>(() =>
    isClientBooted()
      ? readCachedJson<Record<string, NicheCategory>>("leadflow_niche_overrides", {})
      : {}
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
  const [openDrawerInOverride, setOpenDrawerInOverride] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadSuccessPlatform, setDownloadSuccessPlatform] = useState<VcfPlatform | null>(null);
  const [confirmResetAllData, setConfirmResetAllData] = useState(false);
  const [isResettingAllData, setIsResettingAllData] = useState(false);
  const [isMounted, setIsMounted] = useState(() => isClientBooted());
  const [nowMs, setNowMs] = useState(() => (isClientBooted() ? Date.now() : 0));

  const bentoGridRef = useRef<HTMLDivElement>(null);

  const triggerSyncPulse = useCallback(() => {
    setSyncPulse(true);
    setTimeout(() => setSyncPulse(false), 1800);
  }, []);

  // Safe client hydration on cold boot (0ms synchronous cache on subsequent route switches)
  useEffect(() => {
    if (isClientBooted()) return;
    const id = requestAnimationFrame(() => {
      markClientBooted();
      setIsMounted(true);
      setNowMs(Date.now());
      if (typeof window !== "undefined" && window.innerWidth < 768) {
        setQueueViewMode("focus");
      }
      try {
        const savedPitch = localStorage.getItem("leadflow_pitch_template");
        if (
          savedPitch &&
          savedPitch.trim() &&
          !savedPitch.includes("Came across your place on Google Maps")
        ) {
          setPitchTemplate(savedPitch);
        }

        const savedLeads = localStorage.getItem("leadflow_saved_leads");
        if (savedLeads) {
          const parsed = JSON.parse(savedLeads);
          if (Array.isArray(parsed) && parsed.length > 0) setLeads(parsed);
        }

        const savedStats = localStorage.getItem("leadflow_saved_stats");
        if (savedStats) setScrapeStats(JSON.parse(savedStats));

        const savedKeys = localStorage.getItem("leadflow_apify_keys");
        if (savedKeys) {
          const parsed = JSON.parse(savedKeys);
          if (Array.isArray(parsed) && parsed.length > 0) setCustomKeys(parsed);
        }

        const memCrm = getCachedMemoryLeads();
        if (memCrm && memCrm.length > 0) {
          setCrmLeads(memCrm);
        } else {
          const savedCrm = localStorage.getItem("leadflow_crm_leads");
          if (savedCrm) {
            const parsed = JSON.parse(savedCrm);
            if (Array.isArray(parsed) && parsed.length > 0) setCrmLeads(parsed);
          }
        }

        const savedOpened = localStorage.getItem("leadflow_opened_ids");
        if (savedOpened) {
          const parsed = JSON.parse(savedOpened);
          if (Array.isArray(parsed)) setOpenedIds(new Set(parsed));
        }

        const savedStarred = localStorage.getItem("leadflow_starred_ids");
        if (savedStarred) {
          const parsed = JSON.parse(savedStarred);
          if (Array.isArray(parsed)) setStarredIds(new Set(parsed));
        }

        const savedQuery = localStorage.getItem("leadflow_last_query");
        if (savedQuery) setSearchQuery(savedQuery);

        const savedRecent = localStorage.getItem("leadflow_recent_searches");
        if (savedRecent) {
          const parsed = JSON.parse(savedRecent);
          if (Array.isArray(parsed)) setRecentSearches(parsed);
        }

        const savedCalled = localStorage.getItem("leadflow_called_ids");
        if (savedCalled) {
          const parsed = JSON.parse(savedCalled);
          if (Array.isArray(parsed)) setCalledIds(new Set(parsed));
        }

        const savedNiches = localStorage.getItem("leadflow_niche_overrides");
        if (savedNiches) {
          const parsed = JSON.parse(savedNiches);
          if (parsed && typeof parsed === "object") setLeadNicheOverrides(parsed);
        }

        const savedTemplateOverrides = localStorage.getItem("leadflow_template_overrides_v1");
        if (savedTemplateOverrides) {
          const parsed = JSON.parse(savedTemplateOverrides);
          if (parsed && typeof parsed === "object") setLeadTemplateOverrides(parsed);
        }

        setOfferConfig(getCachedMemorySettings()?.config ?? loadOfferSettings());
      } catch {}
    });
    return () => cancelAnimationFrame(id);
  }, []);

  // Persist states cleanly after mount
  useEffect(() => {
    if (!isMounted) return;
    try {
      localStorage.setItem("leadflow_pitch_template", pitchTemplate);
      localStorage.setItem("leadflow_opened_ids", JSON.stringify(Array.from(openedIds)));
      localStorage.setItem("leadflow_called_ids", JSON.stringify(Array.from(calledIds)));
      localStorage.setItem("leadflow_starred_ids", JSON.stringify(Array.from(starredIds)));
      localStorage.setItem("leadflow_niche_overrides", JSON.stringify(leadNicheOverrides));
      localStorage.setItem("leadflow_template_overrides_v1", JSON.stringify(leadTemplateOverrides));
      localStorage.setItem("leadflow_last_query", searchQuery);
      localStorage.setItem("leadflow_recent_searches", JSON.stringify(recentSearches));
      saveOfferSettings(offerConfig);
      if (leads.length > 0) localStorage.setItem("leadflow_saved_leads", JSON.stringify(leads));
      if (scrapeStats) localStorage.setItem("leadflow_saved_stats", JSON.stringify(scrapeStats));
      if (crmLeads.length > 0) localStorage.setItem("leadflow_crm_leads", JSON.stringify(crmLeads));
    } catch {}
  }, [
    isMounted,
    pitchTemplate,
    openedIds,
    calledIds,
    starredIds,
    leadNicheOverrides,
    leadTemplateOverrides,
    offerConfig,
    searchQuery,
    recentSearches,
    leads,
    scrapeStats,
    crmLeads,
  ]);

  const applySyncedSupabaseLeads = useCallback((sbLeads: CRMLead[] | null) => {
    if (sbLeads === null) return;
    if (sbLeads.length === 0) {
      clearCachedLeadState();
      setCrmLeads([]);
      setLeads([]);
      setScrapeStats(null);
      setOpenedIds(new Set());
      setCalledIds(new Set());
      setStarredIds(new Set());
      setLeadNicheOverrides({});
      setLeadTemplateOverrides({});
      setSelectedLead(null);
      return;
    }

    setCrmLeads((prev) => {
      const map = new Map<string, CRMLead>();
      prev.forEach((l) => map.set(l.id || l.contact, l));
      sbLeads.forEach((l) => {
        const k = l.id || l.contact;
        map.set(k, { ...(map.get(k) || {}), ...l });
      });
      return Array.from(map.values());
    });
  }, []);

  const hydrateSupabaseWorkspace = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    try {
      const [settingsRes, sbLeads] = await Promise.all([
        loadAgencySettingsFromSupabase(),
        fetchLeadsFromSupabase(),
      ]);
      if (settingsRes) {
        setOfferConfig(settingsRes.config);
        setDailyLimit(settingsRes.dailyLimit);
        setBatchSize(settingsRes.batchSize);
      }
      applySyncedSupabaseLeads(sbLeads);
    } catch {}
  }, [applySyncedSupabaseLeads]);

  // Fetch initial Key Pool & subscribe to Supabase Auth session
  useEffect(() => {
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
      .then((res) => res.json())
      .then((data: { totalConfigured?: number; keys?: ApifyKeySummary[] }) => {
        if (data && typeof data.totalConfigured === "number") {
          setActiveKeyInfo((prev) => ({
            index: 0,
            masked: data.keys?.[0]?.maskedToken || "ENV KEY",
            total: Math.max(data.totalConfigured ?? 1, 1),
            keyRotated: prev?.keyRotated,
            rotationMessage: prev?.rotationMessage,
          }));
        }
        if (data && Array.isArray(data.keys)) {
          setKeySummaries(data.keys);
        }
      })
      .catch(() => {});

    if (!isSupabaseConfigured) {
      router.replace("/login");
      return;
    }

    // initialUser was already verified by requirePageUser() on the server;
    // start background revalidation immediately without waiting for another auth waterfall.
    let active = true;
    Promise.resolve().then(() => {
      if (active) void hydrateSupabaseWorkspace();
    });

    const unsubscribe = subscribeAuthChanges((event, user) => {
      setAuthUser(user);
      if (user && (event === "TOKEN_REFRESHED" || (event === "SIGNED_IN" && user.id !== initialUser.id))) {
        hydrateSupabaseWorkspace();
      } else if (event === "SIGNED_OUT") {
        setCrmLeads([]);
        router.replace("/login");
        router.refresh();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [hydrateSupabaseWorkspace, initialUser.id, router]);

  async function handleSignOut() {
    await signOutUser();
    setAuthUser(null);
    setCrmLeads([]);
    router.replace("/login");
    router.refresh();
  }

  // ⌘K / Ctrl+K Quick Search Shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowSearchInput(true);
        setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Subtle entrance only on initial cold boot (0ms instant switch afterward)
  const hasAnimatedOverviewRef = useRef(isClientBooted());
  useEffect(() => {
    if (!isMounted || navView !== "overview" || hasAnimatedOverviewRef.current) return;
    hasAnimatedOverviewRef.current = true;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".bento-card",
        { y: 10, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.25, stagger: 0.04, ease: "power2.out", clearProps: "transform" }
      );
    }, bentoGridRef);
    return () => ctx.revert();
  }, [isMounted, navView]);

  // Derived Location
  const autoDetectedLocation = useMemo(() => extractLocationFromQuery(searchQuery), [searchQuery]);
  const effectiveLocation = locationOverride.trim() || autoDetectedLocation;

  // Map CRM records by id or contact for instant row state lookup
  const crmMap = useMemo(() => {
    const m = new Map<string, CRMLead>();
    for (const c of crmLeads) {
      if (c.id) m.set(c.id, c);
      if (c.contact) m.set(c.contact, c);
    }
    return m;
  }, [crmLeads]);

  const getCrmForLead = useCallback(
    (lead: ScrapedLead): CRMLead | undefined =>
      crmMap.get(lead.id) || crmMap.get(lead.whatsappPhone) || crmMap.get(lead.phone),
    [crmMap]
  );

  const getLeadNiche = useCallback(
    (lead: ScrapedLead): NicheCategory => {
      if (leadNicheOverrides[lead.id]) return leadNicheOverrides[lead.id];
      const crmNiche = getCrmForLead(lead)?.niche;
      const detected = classifyNiche(lead.category || crmNiche, lead.title);
      if (detected !== "other") return detected;
      const matched = NICHE_CATEGORIES.find((c) => c.label === crmNiche);
      if (matched) return matched.id;
      return classifyNiche(lead.category, lead.title, crmNiche ? "" : searchQuery);
    },
    [leadNicheOverrides, getCrmForLead, searchQuery]
  );

  const getLeadCity = useCallback(
    (lead: ScrapedLead): string => getCrmForLead(lead)?.city?.trim() || "",
    [getCrmForLead]
  );

  const overviewCities = useMemo(() => {
    const s = new Set<string>();
    leads.forEach((l) => {
      const c = getLeadCity(l);
      if (c) s.add(c);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [leads, getLeadCity]);

  const nicheCounts = useMemo(() => {
    const counts: Record<NicheFilter, number> = {
      all: leads.length,
      hospitality: 0,
      medical: 0,
      retail: 0,
      other: 0,
    };
    leads.forEach((l) => {
      counts[getLeadNiche(l)]++;
    });
    return counts;
  }, [leads, getLeadNiche]);

  const followUpDueCount = useMemo(() => {
    return leads.filter((l) => isFollowUpDue(getCrmForLead(l), nowMs)).length;
  }, [leads, getCrmForLead, nowMs]);

  const analytics = useMemo(() => computeWinRateAnalytics(crmLeads), [crmLeads]);

  // Filtered & Optionally Opportunity-Sorted Leads for Overview List
  const filteredLeads = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    const list = leads
      .map((lead, index) => ({
        lead,
        index,
        niche: getLeadNiche(lead),
        opportunity: computeOpportunity(lead),
      }))
      .filter(({ lead, index, niche }) => {
        if (nicheFilter !== "all" && niche !== nicheFilter) return false;
        if (
          overviewCityFilter !== "all" &&
          getLeadCity(lead).toLowerCase() !== overviewCityFilter.toLowerCase()
        ) {
          return false;
        }

        const crm = getCrmForLead(lead);
        const isSent = Boolean(crm?.msg_sent || openedIds.has(lead.id));

        if (overviewFilter === "pending" && isSent) return false;
        if (overviewFilter === "msg_sent" && !isSent) return false;
        if (overviewFilter === "followup_due" && !isFollowUpDue(crm, nowMs)) return false;
        if (overviewFilter === "replied" && !crm?.replied) return false;
        if (overviewFilter === "demo_sent" && !crm?.demo_sent) return false;
        if (overviewFilter === "delivered" && !crm?.delivered) return false;
        if (overviewFilter === "starred" && !starredIds.has(lead.id)) return false;

        if (!q) return true;
        const serialNum = index + 1;
        const serialCode = `#${String(serialNum).padStart(2, "0")}`;
        const rawSerialCode = `#${serialNum}`;
        const serial = buildSequentialContactName(lead.title, effectiveLocation, serialNum).toLowerCase();
        return (
          serialCode.includes(q) ||
          rawSerialCode.includes(q) ||
          String(serialNum) === q ||
          serial.includes(q) ||
          lead.title.toLowerCase().includes(q) ||
          lead.phone.toLowerCase().includes(q) ||
          (lead.address?.toLowerCase().includes(q) ?? false) ||
          (lead.category?.toLowerCase().includes(q) ?? false) ||
          getNicheMeta(niche).label.toLowerCase().includes(q)
        );
      });

    const ordered = sortByOpportunity
      ? [...list].sort((a, b) => b.opportunity.score - a.opportunity.score)
      : list;

    if (overviewFilter !== "all") return ordered;
    // Push already-messaged leads behind pending leads so the next unsent client stays on top
    const unsent = ordered.filter(({ lead }) => {
      const crm = getCrmForLead(lead);
      return !(crm?.msg_sent || openedIds.has(lead.id));
    });
    const sent = ordered.filter(({ lead }) => {
      const crm = getCrmForLead(lead);
      return Boolean(crm?.msg_sent || openedIds.has(lead.id));
    });
    return [...unsent, ...sent];
  }, [
    leads,
    tableFilter,
    overviewCityFilter,
    overviewFilter,
    nicheFilter,
    sortByOpportunity,
    openedIds,
    starredIds,
    effectiveLocation,
    nowMs,
    getCrmForLead,
    getLeadCity,
    getLeadNiche,
  ]);

  // Metrics Calculation for Bento Cards
  const bentoMetrics = useMemo(() => {
    const total = leads.length || crmLeads.length;
    const activeSet = leads.length > 0 ? leads.map((l) => getCrmForLead(l)) : crmLeads;

    let msgSent = 0;
    let replied = 0;
    let demoOrDelivered = 0;
    let sentToday = 0;
    let sent7D = 0;
    const todayStr = nowMs > 0 ? new Date(nowMs).toISOString().slice(0, 10) : "";
    const sevenDaysAgo = nowMs > 0 ? nowMs - 7 * 24 * 60 * 60 * 1000 : 0;

    leads.forEach((l) => {
      const c = getCrmForLead(l);
      const sent = Boolean(c?.msg_sent || openedIds.has(l.id));
      if (sent) {
        msgSent++;
        const ts = c?.msg_sent_at || c?.last_updated;
        if (!ts || ts.slice(0, 10) === todayStr) sentToday++;
        if (!ts || new Date(ts).getTime() >= sevenDaysAgo) sent7D++;
      }
      if (c?.replied) replied++;
      if (c?.demo_sent || c?.delivered) demoOrDelivered++;
    });

    if (leads.length === 0) {
      activeSet.forEach((c) => {
        if (!c) return;
        if (c.msg_sent) {
          msgSent++;
          const ts = c.msg_sent_at || c.last_updated;
          if (ts && ts.slice(0, 10) === todayStr) sentToday++;
          if (ts && new Date(ts).getTime() >= sevenDaysAgo) sent7D++;
        }
        if (c.replied) replied++;
        if (c.demo_sent || c.delivered) demoOrDelivered++;
      });
    }

    const timeframeSent = timeframe === "TODAY" ? sentToday : timeframe === "7D" ? sent7D : msgSent;
    const denom = total || maxResults || 20;
    const timeframeRate = denom > 0 ? Math.min(100, Math.round((timeframeSent / denom) * 100)) : 0;

    return {
      total,
      msgSent,
      sentToday,
      replied,
      demoOrDelivered,
      timeframeSent,
      timeframeDenom: total || maxResults,
      timeframeRate,
      msgRate: total > 0 ? Math.round((msgSent / total) * 100) : 0,
      replyRate: msgSent > 0 ? Math.round((replied / msgSent) * 100) : 0,
      convRate: total > 0 ? Math.round((demoOrDelivered / total) * 100) : 0,
    };
  }, [leads, crmLeads, openedIds, timeframe, maxResults, getCrmForLead, nowMs]);

  // Focus Mode Queue: active filters (City, Niche, Search, Opportunity) scoped to Pending leads
  const focusScopeList = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    const list = leads
      .map((lead, index) => ({
        lead,
        index,
        niche: getLeadNiche(lead),
        opportunity: computeOpportunity(lead),
      }))
      .filter(({ lead, index, niche }) => {
        if (nicheFilter !== "all" && niche !== nicheFilter) return false;
        if (
          overviewCityFilter !== "all" &&
          getLeadCity(lead).toLowerCase() !== overviewCityFilter.toLowerCase()
        ) {
          return false;
        }
        const crm = getCrmForLead(lead);
        if (overviewFilter === "followup_due" && !isFollowUpDue(crm, nowMs)) return false;
        if (overviewFilter === "starred" && !starredIds.has(lead.id)) return false;
        if (!q) return true;
        const serialNum = index + 1;
        const serialCode = `#${String(serialNum).padStart(2, "0")}`;
        const rawSerialCode = `#${serialNum}`;
        const serial = buildSequentialContactName(lead.title, effectiveLocation, serialNum).toLowerCase();
        return (
          serialCode.includes(q) ||
          rawSerialCode.includes(q) ||
          String(serialNum) === q ||
          serial.includes(q) ||
          lead.title.toLowerCase().includes(q) ||
          lead.phone.toLowerCase().includes(q) ||
          (lead.address?.toLowerCase().includes(q) ?? false) ||
          (lead.category?.toLowerCase().includes(q) ?? false) ||
          getNicheMeta(niche).label.toLowerCase().includes(q)
        );
      });

    const ordered = sortByOpportunity
      ? [...list].sort((a, b) => b.opportunity.score - a.opportunity.score)
      : list;

    if (overviewFilter !== "all") return ordered;
    // Push already-messaged leads behind pending leads so the next unsent client stays on top
    const unsent = ordered.filter(({ lead }) => {
      const crm = getCrmForLead(lead);
      return !(crm?.msg_sent || openedIds.has(lead.id));
    });
    const sent = ordered.filter(({ lead }) => {
      const crm = getCrmForLead(lead);
      return Boolean(crm?.msg_sent || openedIds.has(lead.id));
    });
    return [...unsent, ...sent];
  }, [
    leads,
    tableFilter,
    overviewCityFilter,
    overviewFilter,
    nicheFilter,
    sortByOpportunity,
    starredIds,
    effectiveLocation,
    nowMs,
    getCrmForLead,
    getLeadCity,
    getLeadNiche,
  ]);

  const focusPendingAll = useMemo(
    () =>
      focusScopeList.filter(({ lead }) => {
        const crm = getCrmForLead(lead);
        return !(crm?.msg_sent || openedIds.has(lead.id));
      }),
    [focusScopeList, getCrmForLead, openedIds]
  );

  const focusQueueLeads = useMemo(
    () => focusPendingAll.filter(({ lead }) => !focusSkippedIds.has(lead.id)),
    [focusPendingAll, focusSkippedIds]
  );

  const focusSkippedCount = focusPendingAll.length - focusQueueLeads.length;
  const focusCompletedInScope = focusScopeList.length - focusPendingAll.length;
  const focusCurrent = focusQueueLeads[0] ?? null;

  // Next Batch of unsent leads (respecting configurable batchSize)
  const nextBatchLeads = useMemo(() => {
    const limit = Math.max(1, batchSize);
    return leads
      .filter((l) => {
        const c = getCrmForLead(l);
        return !c?.msg_sent && !openedIds.has(l.id);
      })
      .slice(0, limit);
  }, [leads, openedIds, getCrmForLead, batchSize]);

  const totalPages = Math.max(1, Math.ceil(filteredLeads.length / LEADS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * LEADS_PER_PAGE;
  const paginatedLeads = useMemo(
    () => filteredLeads.slice(pageStart, pageStart + LEADS_PER_PAGE),
    [filteredLeads, pageStart]
  );

  // CRM Pipeline derivations
  const crmCities = useMemo(() => {
    const s = new Set<string>();
    crmLeads.forEach((l) => l.city?.trim() && s.add(l.city.trim()));
    return Array.from(s).sort();
  }, [crmLeads]);

  const crmCounts = useMemo(() => ({
    all: crmLeads.length,
    ready: filterByStatus(crmLeads, "ready").length,
    follow_up: filterByStatus(crmLeads, "follow_up").length,
    active_replies: filterByStatus(crmLeads, "active_replies").length,
    in_production: filterByStatus(crmLeads, "in_production").length,
    completed: filterByStatus(crmLeads, "completed").length,
  }), [crmLeads]);

  const filteredCRMLeads = useMemo(() => {
    let list = filterByStatus(crmLeads, crmStatusFilter);
    if (crmCityFilter !== "all") {
      list = list.filter((l) => l.city.toLowerCase() === crmCityFilter.toLowerCase());
    }
    const q = crmSearch.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (l) =>
          l.business_name.toLowerCase().includes(q) ||
          l.contact.toLowerCase().includes(q) ||
          l.city.toLowerCase().includes(q) ||
          l.niche.toLowerCase().includes(q) ||
          (l.notes && l.notes.toLowerCase().includes(q))
      );
    }
    if (crmSortMode === "recent") return sortByLastUpdated(list);
    return [...list].sort((a, b) => {
      const count = (x: CRMLead) =>
        [x.msg_sent, x.replied, x.demo_sent, x.details_received, x.in_progress, x.delivered].filter(Boolean).length;
      return count(b) - count(a);
    });
  }, [crmLeads, crmStatusFilter, crmCityFilter, crmSearch, crmSortMode]);

  // Handlers
  function handleUpdateCRMLead(id: string, patch: Partial<CRMLead>, fallbackLead?: ScrapedLead) {
    const now = new Date().toISOString();
    setCrmLeads((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      if (idx !== -1) {
        return prev.map((l) => (l.id === id ? { ...l, ...patch, last_updated: now } : l));
      }
      if (fallbackLead) {
        const base = scrapedToCRM(fallbackLead, searchQuery);
        return [{ ...base, ...patch, last_updated: now }, ...prev];
      }
      return prev;
    });
  }

  async function handleToggleStage(lead: ScrapedLead, field: CRMCheckField) {
    const existing = getCrmForLead(lead);
    const currentVal = Boolean(existing?.[field] || (field === "msg_sent" && openedIds.has(lead.id)));
    const nextVal = !currentVal;
    const now = new Date().toISOString();
    const notes = existing?.notes || buildLeadNotes(lead);

    const patch: Partial<CRMLead> = {
      [field]: nextVal,
      notes,
      last_updated: now,
      ...(field === "msg_sent" && nextVal ? { msg_sent_at: now } : {}),
    };

    if (field === "msg_sent") {
      setOpenedIds((prev) => {
        const next = new Set(prev);
        if (nextVal) next.add(lead.id);
        else next.delete(lead.id);
        return next;
      });
    }

    handleUpdateCRMLead(lead.id, patch, lead);
    const fullRecord: CRMLead = {
      ...(existing || scrapedToCRM(lead, searchQuery)),
      ...patch,
    };
    const sbRes = await upsertSingleLeadToSupabase(fullRecord);
    if (sbRes.ok) triggerSyncPulse();
  }

  async function handleSaveNotes(lead: ScrapedLead, notes: string) {
    const existing = getCrmForLead(lead);
    const patch: Partial<CRMLead> = { notes, last_updated: new Date().toISOString() };
    handleUpdateCRMLead(lead.id, patch, lead);
    const fullRecord: CRMLead = {
      ...(existing || scrapedToCRM(lead, searchQuery)),
      ...patch,
    };
    const sbRes = await upsertSingleLeadToSupabase(fullRecord);
    if (sbRes.ok) triggerSyncPulse();
  }

  function handleDirectCall(lead: ScrapedLead) {
    setCalledIds((prev) => new Set([...prev, lead.id]));
    const existing = getCrmForLead(lead);
    const niche = getLeadNiche(lead);
    const nicheLabel = getNicheMeta(niche).label;
    const baseNotes = existing?.notes || buildLeadNotes(lead);
    const updatedNotes = upsertNoteTag(baseNotes, "Call", "Dialed");
    const now = new Date().toISOString();

    const record: CRMLead = {
      ...(existing || scrapedToCRM(lead, searchQuery)),
      business_name: lead.title,
      city: getLeadCity(lead) || effectiveLocation || existing?.city || "Local",
      niche: nicheLabel,
      contact: lead.whatsappPhone || lead.phone,
      notes: updatedNotes,
      last_updated: now,
    };
    handleUpdateCRMLead(lead.id, record, lead);
    upsertSingleLeadToSupabase(record).then((sb) => {
      if (sb.ok) triggerSyncPulse();
    });
  }

  async function handleSendWhatsApp(
    lead: ScrapedLead,
    mode: "desktop" | "web",
    customMessage?: string,
    explicitOfferLabel?: string
  ) {
    const niche = getLeadNiche(lead);
    const nicheLabel = getNicheMeta(niche).label;
    const override = leadTemplateOverrides[lead.id];
    const leadCity = getLeadCity(lead) || effectiveLocation;
    const built = buildLeadOutreachMessage(lead, offerConfig, {
      nicheOverride: niche,
      city: leadCity,
      templateOverride: override,
    });
    const resolvedOfferLabel = explicitOfferLabel || built.offerLabel;
    const msg = customMessage ?? built.message;

    setOpenedIds((prev) => new Set([...prev, lead.id]));
    const existing = getCrmForLead(lead);
    const now = new Date().toISOString();
    const baseNotes = existing?.notes || buildLeadNotes(lead);
    const addressNotes = upsertNoteTag(baseNotes, "Offer", resolvedOfferLabel);

    const record: CRMLead = {
      ...(existing || scrapedToCRM(lead, searchQuery)),
      business_name: lead.title,
      city: leadCity || existing?.city || "Local",
      niche: nicheLabel,
      contact: lead.whatsappPhone || lead.phone,
      msg_sent: true,
      notes: addressNotes,
      msg_sent_at: now,
      last_updated: now,
    };

    handleUpdateCRMLead(lead.id, record, lead);
    upsertSingleLeadToSupabase(record).then((sb) => {
      if (sb.ok) triggerSyncPulse();
    });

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
    setOpenedIds((prev) => new Set([...prev, lead.id]));

    const existing = getCrmForLead(lead);
    const niche = getLeadNiche(lead);
    const nicheLabel = getNicheMeta(niche).label;
    const now = new Date().toISOString();
    const baseNotes = existing?.notes || buildLeadNotes(lead);
    const updatedNotes = upsertNoteTag(
      baseNotes,
      "Quote",
      `₹${total.toLocaleString("en-IN")} · ${summary}`
    );

    const record: CRMLead = {
      ...(existing || scrapedToCRM(lead, searchQuery)),
      business_name: lead.title,
      city: getLeadCity(lead) || effectiveLocation || existing?.city || "Local",
      niche: nicheLabel,
      contact: lead.whatsappPhone || lead.phone,
      msg_sent: true,
      demo_sent: true,
      quote_amount: total,
      notes: updatedNotes,
      msg_sent_at: existing?.msg_sent_at || now,
      last_updated: now,
    };

    handleUpdateCRMLead(lead.id, record, lead);
    upsertSingleLeadToSupabase(record).then((sb) => {
      if (sb.ok) triggerSyncPulse();
    });
    openWhatsAppChat(
      lead.whatsappPhone || lead.phone,
      quoteMessage,
      "web",
      offerConfig.whatsappApp || "business"
    );
  }

  function handleFocusSkip(lead: ScrapedLead) {
    setFocusSkippedIds((prev) => new Set([...prev, lead.id]));
    setFocusUndoStack((prev) => [...prev.slice(-19), { type: "skip", leadId: lead.id }]);
  }

  function handleFocusCopyPitch(lead: ScrapedLead, pitchText: string) {
    navigator.clipboard?.writeText(pitchText).catch(() => {});
    setFocusCopiedId(lead.id);
    setTimeout(() => setFocusCopiedId((p) => (p === lead.id ? null : p)), 1600);
  }

  function handleFocusSendWhatsApp(lead: ScrapedLead, pitchText: string, waUrl: string) {
    const existing = getCrmForLead(lead);
    const prevOpened = openedIds.has(lead.id);
    setFocusUndoStack((prev) => [
      ...prev.slice(-19),
      { type: "sent", leadId: lead.id, prevCrm: existing ? { ...existing } : undefined, prevOpened },
    ]);

    const niche = getLeadNiche(lead);
    const nicheLabel = getNicheMeta(niche).label;
    const override = leadTemplateOverrides[lead.id];
    const resolved = resolveLeadOutreach(
      niche,
      offerConfig,
      offerConfig.activeCategoryMessageMode === "cold" ? "cold" : "initial",
      override
    );
    const now = new Date().toISOString();
    const baseNotes = existing?.notes || buildLeadNotes(lead);
    const updatedNotes = upsertNoteTag(baseNotes, "Offer", resolved.offerLabel);

    setOpenedIds((prev) => new Set([...prev, lead.id]));
    const record: CRMLead = {
      ...(existing || scrapedToCRM(lead, searchQuery)),
      business_name: lead.title,
      city: getLeadCity(lead) || effectiveLocation || existing?.city || "Local",
      niche: nicheLabel,
      contact: lead.whatsappPhone || lead.phone,
      msg_sent: true,
      notes: updatedNotes,
      msg_sent_at: now,
      last_updated: now,
    };

    handleUpdateCRMLead(lead.id, record, lead);
    upsertSingleLeadToSupabase(record).then((sb) => {
      if (sb.ok) triggerSyncPulse();
    });

    openWhatsAppUrl(waUrl);
  }

  function handleFocusUndo() {
    const last = focusUndoStack[focusUndoStack.length - 1];
    if (!last) return;
    setFocusUndoStack((prev) => prev.slice(0, -1));

    if (last.type === "skip") {
      setFocusSkippedIds((prev) => {
        const next = new Set(prev);
        next.delete(last.leadId);
        return next;
      });
      return;
    }

    const lead = leads.find((l) => l.id === last.leadId);
    const existing = last.prevCrm || (lead ? getCrmForLead(lead) : undefined);
    setOpenedIds((prev) => {
      const next = new Set(prev);
      if (last.prevOpened) next.add(last.leadId);
      else next.delete(last.leadId);
      return next;
    });

    const revertedPatch: Partial<CRMLead> = {
      msg_sent: false,
      msg_sent_at: "",
      ...(last.prevCrm ? { notes: last.prevCrm.notes } : {}),
    };
    handleUpdateCRMLead(last.leadId, revertedPatch, lead);

    if (existing || lead) {
      const fullRecord: CRMLead = {
        ...(existing || scrapedToCRM(lead!, searchQuery)),
        ...revertedPatch,
        last_updated: new Date().toISOString(),
      };
      upsertSingleLeadToSupabase(fullRecord).then((sb) => {
        if (sb.ok) triggerSyncPulse();
      });
    }
  }

  async function handleRunScraper(e: React.FormEvent) {
    e.preventDefault();
    const trimmedQuery = searchQuery.trim();
    if (!trimmedQuery) {
      setErrorMessage("Please enter a Google Maps search query.");
      return;
    }

    setIsScraping(true);
    setErrorMessage(null);
    setDownloadSuccessPlatform(null);

    try {
      const response = await fetch("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          searchQuery: trimmedQuery,
          maxResults: Number.isFinite(maxResults) && maxResults > 0 ? maxResults : 20,
          customApiTokens: customKeys.length > 0 ? customKeys : undefined,
        }),
      });
      const data = (await response.json()) as ScrapeResponseBody;
      if (!response.ok) throw new Error(data.error || `Scraper failed (${response.status})`);

      const { added, skippedCount } = deduplicateScrapedLeads(data.leads, leads, crmLeads);
      setLeads((prev) => [...added, ...prev]);
      setScrapeStats({ totalRaw: data.totalRaw, filteredOut: data.filteredOut });

      setScrapeToast(
        skippedCount > 0
          ? `Added ${added.length} new leads • Skipped ${skippedCount} duplicates`
          : `Added ${added.length} new leads`
      );
      setTimeout(() => setScrapeToast(null), 5000);

      if (added.length > 0) {
        const overrideMap: Record<string, NicheCategory> = {};
        const freshCRM = added.map((l) => {
          const item = scrapedToCRM(l, trimmedQuery);
          if (selectedScrapeNiche !== "all") {
            overrideMap[l.id] = selectedScrapeNiche;
            item.niche = getNicheMeta(selectedScrapeNiche).label;
          }
          return item;
        });
        if (selectedScrapeNiche !== "all") {
          setLeadNicheOverrides((prev) => ({ ...prev, ...overrideMap }));
          setNicheFilter(selectedScrapeNiche);
        } else {
          setNicheFilter("all");
        }
        setCrmLeads((prev) => [...freshCRM, ...prev]);
        if (isSupabaseConfigured) {
          upsertLeadsToSupabase(freshCRM).then((sbRes) => {
            triggerSyncPulse();
            setSyncStatus(
              `Synced ${sbRes.inserted} to Supabase${sbRes.skipped ? ` (${sbRes.skipped} dupes)` : ""}`
            );
            setTimeout(() => setSyncStatus(null), 4000);
          });
        }
      }

      if (data.totalKeysConfigured) {
        setActiveKeyInfo({
          index: data.activeKeyIndex ?? 0,
          masked: data.activeKeyMasked ?? "Key Active",
          total: data.totalKeysConfigured,
          keyRotated: data.keyRotated,
          rotationMessage: data.rotationMessage,
        });
      }

      setTableFilter("");
      setRecentSearches((prev) =>
        [trimmedQuery, ...prev.filter((q) => q.toLowerCase() !== trimmedQuery.toLowerCase())].slice(0, 6)
      );
      setIsScrapeModalOpen(false);
      setNavView("overview");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to run Apify scraper.");
    } finally {
      setIsScraping(false);
    }
  }

  async function handleManualSync() {
    if (isSupabaseConfigured && !authUser && !initialUser.id) {
      router.replace("/login");
      return;
    }
    setIsSyncingDb(true);
    setSyncStatus(null);
    try {
      if (!isSupabaseConfigured) {
        setSyncStatus("Add Supabase key in .env.local");
        return;
      }
      const sbLeads = await fetchLeadsFromSupabase({ force: true });
      if (!sbLeads) throw new Error("Could not reach Supabase");
      applySyncedSupabaseLeads(sbLeads);
      triggerSyncPulse();
      setSyncStatus(`Synced ${sbLeads.length} leads`);
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setIsSyncingDb(false);
      setTimeout(() => setSyncStatus(null), 3500);
    }
  }

  async function handleAddSingleKey() {
    const trimmed = keyInputText.trim();
    if (!trimmed) return;
    setIsValidatingKey(true);
    setKeyValidationStatus("Validating with Apify API...");
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: trimmed }),
      });
      const data = (await res.json()) as { valid: boolean; username?: string; plan?: string; error?: string };
      if (!res.ok || !data.valid) {
        setKeyValidationStatus(`Invalid key: ${data.error || "Unauthorized"}`);
      } else {
        const updated = Array.from(new Set([...customKeys, trimmed]));
        setCustomKeys(updated);
        try {
          localStorage.setItem("leadflow_apify_keys", JSON.stringify(updated));
        } catch {}
        setKeyInputText("");
        setKeyValidationStatus(`Verified (${data.username} · ${data.plan})`);
        setTimeout(() => setKeyValidationStatus(null), 3000);
      }
    } catch {
      setKeyValidationStatus("Validation failed: network error");
    } finally {
      setIsValidatingKey(false);
    }
  }

  function handleRemoveCustomKey(index: number) {
    const updated = customKeys.filter((_, i) => i !== index);
    setCustomKeys(updated);
    try {
      localStorage.setItem("leadflow_apify_keys", JSON.stringify(updated));
    } catch {}
  }

  function handleTriggerDownload(platform: VcfPlatform) {
    if (leads.length === 0) return;
    void downloadVcf(leads, effectiveLocation, platform).then((outcome) => {
      if (outcome === "cancelled") return;
      setDownloadSuccessPlatform(platform);
      setTimeout(() => setDownloadSuccessPlatform(null), 3500);
      if (outcome === "shared") {
        setScrapeToast(
          `iPhone batch ready (${leads.length} leads) — tap "Contacts" in Share Sheet → "Add All ${leads.length} Contacts".`
        );
        setTimeout(() => setScrapeToast(null), 6000);
      }
    });
  }

  function handleExportActiveBatchVcf(platform: VcfPlatform) {
    const targetLeads =
      filteredLeads.length > 0 ? filteredLeads.map((item) => item.lead) : leads;
    if (targetLeads.length === 0) return;
    const loc =
      overviewCityFilter !== "all" ? overviewCityFilter : effectiveLocation;
    void downloadVcf(targetLeads, loc, platform).then((outcome) => {
      if (outcome === "cancelled") return;
      setDownloadSuccessPlatform(platform);
      setTimeout(() => setDownloadSuccessPlatform(null), 3500);
      if (outcome === "shared") {
        setScrapeToast(
          `iPhone batch ready (${targetLeads.length} leads) — tap "Contacts" in Share Sheet → "Add All ${targetLeads.length} Contacts".`
        );
        setTimeout(() => setScrapeToast(null), 6000);
      }
    });
  }

  function handleClearLeads() {
    setLeads([]);
    setScrapeStats(null);
    setOpenedIds(new Set());
    setTableFilter("");
    try {
      localStorage.removeItem("leadflow_saved_leads");
      localStorage.removeItem("leadflow_saved_stats");
      localStorage.removeItem("leadflow_opened_ids");
    } catch {}
  }

  function handleClearCRM() {
    if (typeof window !== "undefined" && window.confirm("Clear local CRM cache? Your Supabase database remains intact.")) {
      setCrmLeads([]);
      try {
        localStorage.removeItem("leadflow_crm_leads");
      } catch {}
    }
  }

  async function handleResetAllLeadsAndBatches() {
    setIsResettingAllData(true);
    setErrorMessage(null);
    try {
      if (isSupabaseConfigured) {
        const res = await deleteAllLeadsFromSupabase();
        if (!res.ok) {
          setErrorMessage(`Failed to delete saved leads in Supabase: ${res.error || "Unknown error"}`);
          return;
        }
      }

      clearCachedLeadState();
      setLeads([]);
      setCrmLeads([]);
      setScrapeStats(null);
      setOpenedIds(new Set());
      setCalledIds(new Set());
      setStarredIds(new Set());
      setLeadNicheOverrides({});
      setLeadTemplateOverrides({});
      setSelectedLead(null);
      setTableFilter("");
      setOverviewCityFilter("all");
      setOverviewFilter("all");
      setNicheFilter("all");
      setCrmCityFilter("all");
      setCrmStatusFilter("all");
      setCrmSearch("");
      setCurrentPage(1);
      setConfirmResetAllData(false);
      setSyncStatus("Workspace Reset");
      setScrapeToast("Cleared all saved leads, scrape batches, and local cache.");
      triggerSyncPulse();
    } finally {
      setIsResettingAllData(false);
    }
  }

  function toggleStar(id: string) {
    setStarredIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleCopyPhone(lead: ScrapedLead) {
    try {
      await navigator.clipboard.writeText(lead.phone);
      setCopiedId(lead.id);
      setTimeout(() => setCopiedId(null), 1400);
    } catch {}
  }

  const selectedLeadCrm = selectedLead ? getCrmForLead(selectedLead) : undefined;
  const selectedLeadSerial = selectedLead
    ? buildSequentialContactName(
        selectedLead.title,
        effectiveLocation,
        Math.max(0, leads.findIndex((l) => l.id === selectedLead.id)) + 1
      )
    : "";

  const totalBatches = Math.max(1, Math.ceil(leads.length / Math.max(1, batchSize)));
  const activeBatchNum = Math.min(
    totalBatches,
    Math.floor(openedIds.size / Math.max(1, batchSize)) + 1
  );
  const pendingCount = Math.max(0, leads.length - bentoMetrics.msgSent);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-[#B2B5B8] p-0 sm:p-4 lg:p-6">
      <div className="mx-auto flex min-h-screen w-full max-w-[1460px] flex-col overflow-x-clip rounded-none bg-white text-[#1D1E22] shadow-[0_24px_70px_-15px_rgba(18,22,28,0.22)] sm:min-h-[calc(100vh-3rem)] sm:rounded-[30px] lg:flex-row">
        {/* LEFT SOFT STONE NAVIGATION RAIL + STICKY MOBILE TOP BAR + SLIDE-OVER DRAWER */}
        <aside className="sticky top-0 z-30 flex w-full shrink-0 flex-col justify-between border-b border-[#ECEEF2]/90 bg-white/90 backdrop-blur-md lg:static lg:z-auto lg:w-[224px] lg:border-r lg:border-b-0 lg:bg-[#F7F8F9] lg:backdrop-blur-none">
          {(() => {
            const navItems = [
              {
                id: "overview" as const,
                label: "Overview",
                icon: Home,
                active: navView === "overview" && overviewFilter !== "followup_due",
                onClick: () => {
                  setNavView("overview");
                  if (overviewFilter === "followup_due") setOverviewFilter("all");
                  setMobileNavOpen(false);
                },
              },
              {
                id: "pipeline" as const,
                label: "Pipeline List",
                icon: ListChecks,
                active: navView === "pipeline",
                onClick: () => {
                  setNavView("pipeline");
                  setMobileNavOpen(false);
                },
              },
              {
                id: "followup" as const,
                label: "Follow-ups",
                icon: Clock,
                badge: followUpDueCount > 0 ? followUpDueCount : undefined,
                active: navView === "overview" && overviewFilter === "followup_due",
                onClick: () => {
                  setNavView("overview");
                  setOverviewFilter("followup_due");
                  setMobileNavOpen(false);
                },
              },
              {
                id: "analytics" as const,
                label: "Analytics",
                icon: BarChart3,
                active: navView === "analytics",
                onClick: () => {
                  setNavView("analytics");
                  setMobileNavOpen(false);
                },
              },
              {
                id: "offers" as const,
                label: "Offer Presets",
                icon: Layers,
                active: isOfferDrawerOpen,
                onClick: () => {
                  setIsOfferDrawerOpen(true);
                  setMobileNavOpen(false);
                },
              },
              {
                id: "settings" as const,
                label: "Exports & Sync",
                icon: SlidersHorizontal,
                active: navView === "settings",
                onClick: () => {
                  setNavView("settings");
                  setMobileNavOpen(false);
                },
              },
            ];

            return (
              <div>
                {/* Sticky Frosted Mobile Header (ONLY Brand + Primary +Scrape + Hamburger) */}
                <div className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 lg:flex-col lg:items-center lg:px-5 lg:pt-7 lg:pb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setNavView("overview");
                      setOverviewFilter("all");
                      setMobileNavOpen(false);
                    }}
                    className="flex cursor-pointer items-center gap-2.5 lg:flex-col lg:gap-1.5"
                    title="LeadFlow Studio"
                  >
                    <span className="flex items-center -space-x-1.5" aria-hidden="true">
                      <span className="h-5 w-5 rounded-full bg-[#F5C954]" />
                      <span className="h-5 w-5 rounded-full bg-[#1D1E22]" />
                    </span>
                    <span className="text-base font-extrabold tracking-tight text-[#1D1E22]">
                      LeadFlow
                    </span>
                  </button>

                  <div className="flex items-center gap-2 lg:hidden">
                    <Link
                      href="/scrape"
                      prefetch={true}
                      className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-full bg-[#1D1E22] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition active:scale-[0.98]"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#F7D774]" />
                      Scrape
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

                {/* Desktop Left Sidebar Nav */}
                <nav
                  className="hidden lg:flex lg:flex-col lg:items-stretch lg:gap-1.5 lg:py-2"
                  aria-label="Workspace navigation"
                >
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={item.onClick}
                        className={`relative mx-3 flex cursor-pointer items-center justify-between gap-2.5 rounded-xl px-4 py-2.5 text-left text-[13px] transition-all ${
                          item.active
                            ? "bg-[#ECEEF1] font-bold text-[#1D1E22]"
                            : "font-medium text-slate-500 hover:bg-[#F0F1F4] hover:text-[#1D1E22]"
                        }`}
                      >
                        {item.active && (
                          <span
                            aria-hidden="true"
                            className="absolute top-1.5 bottom-1.5 -left-3 w-1 rounded-r-full bg-[#1D1E22]"
                          />
                        )}
                        <span className="flex items-center gap-3">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        {typeof item.badge === "number" && (
                          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1D1E22] px-1.5 font-mono text-[10px] font-bold tabular-nums text-white">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  <Link
                    href="/scrape"
                    prefetch={true}
                    className="mx-3 flex items-center justify-between gap-2.5 rounded-xl px-4 py-2.5 text-left text-[13px] font-medium text-slate-500 transition-all hover:bg-[#F0F1F4] hover:text-[#1D1E22]"
                  >
                    <span className="flex items-center gap-3">
                      <Compass className="h-4 w-4 shrink-0" />
                      <span>Scrape</span>
                    </span>
                  </Link>
                </nav>

                {/* Mobile Slide-Over Navigation Drawer (Profile + Nav + Utilities + Single Sign Out) */}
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

                        {/* Agency Workspace Profile Block (Inside Drawer on Mobile) */}
                        <div className="rounded-2xl bg-white p-3.5 shadow-2xs ring-1 ring-[#ECEEF2]">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#CEDCEB] font-mono text-xs font-extrabold text-[#1D1E22]">
                              {String(
                                authUser?.user_metadata?.full_name ||
                                  initialUser.fullName ||
                                  authUser?.email ||
                                  initialUser.email ||
                                  effectiveLocation ||
                                  "LF"
                              )
                                .trim()
                                .slice(0, 2)
                                .toUpperCase()}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-[#1D1E22]">
                                {String(
                                  authUser?.user_metadata?.full_name ||
                                    initialUser.fullName ||
                                    effectiveLocation ||
                                    "LeadFlow Agency"
                                )}
                              </p>
                              <p className="truncate text-[11px] text-slate-400">
                                {authUser?.email || initialUser.email || "Local Outreach Workspace"}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleManualSync}
                            disabled={isSyncingDb}
                            className="mt-2.5 flex w-full cursor-pointer items-center justify-between rounded-xl bg-[#F7F8F9] px-3 py-2 text-[11px] font-semibold text-[#1D1E22]"
                          >
                            <span className="flex items-center gap-1.5">
                              <CheckCircle2
                                className={`h-3.5 w-3.5 ${
                                  authUser ? "text-emerald-500" : "text-amber-500"
                                }`}
                              />
                              <span>
                                {syncStatus ||
                                  (isSyncingDb
                                    ? "Syncing..."
                                    : authUser
                                    ? "Cloud Synced"
                                    : "Local Mode")}
                              </span>
                            </span>
                            <RefreshCw className={`h-3 w-3 text-slate-400 ${isSyncingDb ? "animate-spin" : ""}`} />
                          </button>
                        </div>

                        <nav className="space-y-1" aria-label="Mobile workspace navigation">
                          {navItems.map((item) => {
                            const Icon = item.icon;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={item.onClick}
                                className={`flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs transition ${
                                  item.active
                                    ? "bg-[#1D1E22] font-bold text-white"
                                    : "bg-white font-medium text-[#1D1E22] ring-1 ring-[#ECEEF2]"
                                }`}
                              >
                                <span className="flex items-center gap-2.5">
                                  <Icon className="h-4 w-4 shrink-0" />
                                  <span>{item.label}</span>
                                </span>
                                {typeof item.badge === "number" && (
                                  <span
                                    className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-bold tabular-nums ${
                                      item.active
                                        ? "bg-[#F7D774] text-[#1D1E22]"
                                        : "bg-[#1D1E22] text-white"
                                    }`}
                                  >
                                    {item.badge}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                          <Link
                            href="/scrape"
                            prefetch={true}
                            onClick={() => setMobileNavOpen(false)}
                            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl bg-[#FAF4E6] px-3.5 py-2.5 text-xs font-bold text-[#1D1E22] ring-1 ring-[#F2E6CA]"
                          >
                            <Compass className="h-4 w-4 shrink-0" />
                            <span>Scrape New Leads</span>
                          </Link>
                        </nav>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setIsKeyModalOpen(true);
                              setMobileNavOpen(false);
                            }}
                            className="flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-white px-3 text-[11px] font-semibold text-[#1D1E22] ring-1 ring-[#E5E7EB]"
                          >
                            <Key className="h-3.5 w-3.5" />
                            <span>Keys ({activeKeyInfo?.total ?? 1})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAndroidGuide(true);
                              setMobileNavOpen(false);
                            }}
                            className="flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-white px-3 text-[11px] font-semibold text-[#1D1E22] ring-1 ring-[#E5E7EB]"
                          >
                            <HelpCircle className="h-3.5 w-3.5" />
                            <span>.vcf Guide</span>
                          </button>
                        </div>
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
            );
          })()}

          {/* Bottom Scraper Card (Inspired by Mindease Promo Card) */}
          <div className="hidden lg:flex flex-col items-center px-5 pb-7 pt-4 text-center">
            <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#CEDCEB]/55 text-[#1D1E22]">
              <Compass className="h-6 w-6 text-[#3B5B7E]" />
            </div>
            <p className="text-sm font-bold text-[#1D1E22]">Apify Scraper</p>
            <p className="mt-0.5 text-[11px] font-medium text-slate-400 tabular-nums">
              {activeKeyInfo?.total ?? 1} active key{(activeKeyInfo?.total ?? 1) === 1 ? "" : "s"}
            </p>
            <Link
              href="/scrape"
              prefetch={true}
              className="mt-3.5 w-full cursor-pointer rounded-full bg-[#222428] px-4 py-2.5 text-center text-xs font-semibold text-white transition hover:bg-[#141518] active:scale-[0.98]"
            >
              Scrape New Leads
            </Link>
          </div>
        </aside>

        {/* CENTER MAIN WHITE WORKSPACE */}
        <main className="flex min-w-0 flex-1 flex-col gap-5 bg-white p-4 sm:gap-6 sm:p-6 lg:p-8">
          {/* TOP HEADER BAR */}
          <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-xl font-bold tracking-tight text-[#1D1E22] sm:text-[26px]">
                {navView === "overview"
                  ? "Welcome back, LeadFlow!"
                  : navView === "pipeline"
                  ? "Pipeline List"
                  : navView === "analytics"
                  ? "Analytics & Win Rates"
                  : "Exports & Settings"}
              </h1>
              <p className="mt-0.5 truncate text-xs font-medium text-slate-400">
                {searchQuery
                  ? `${effectiveLocation ? `${effectiveLocation} · ` : ""}${searchQuery} · ${leads.length} scraped · ${crmLeads.length} synced`
                  : "Easily manage your scraped leads, WhatsApp outreach, and pipeline progress"}
              </p>
            </div>

            <div className="hidden lg:flex flex-wrap items-center gap-2">
              {/* Expandable Search (⌘K) */}
              {showSearchInput ? (
                <div className="relative flex w-full items-center sm:w-auto">
                  <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={navView === "pipeline" ? crmSearch : tableFilter}
                    onChange={(e) => {
                      if (navView === "pipeline") {
                        setCrmSearch(e.target.value);
                      } else {
                        setTableFilter(e.target.value);
                        setCurrentPage(1);
                      }
                    }}
                    onBlur={() => {
                      if (!(navView === "pipeline" ? crmSearch : tableFilter)) {
                        setShowSearchInput(false);
                      }
                    }}
                    placeholder="Search leads (⌘K)..."
                    className="w-full rounded-full bg-[#F3F4F6] py-2 pr-3 pl-8 text-base font-medium text-[#1D1E22] placeholder-slate-400 outline-none ring-1 ring-[#1D1E22]/15 sm:w-52 sm:text-xs"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowSearchInput(true);
                    setTimeout(() => searchInputRef.current?.focus(), 40);
                  }}
                  title="Search leads (⌘K)"
                  aria-label="Search leads"
                  className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#F3F4F6] text-[#1D1E22] transition hover:bg-[#E7E9EE]"
                >
                  <Search className="h-4 w-4" />
                </button>
              )}

              {/* Key Pool Circular Button */}
              <button
                type="button"
                onClick={() => setIsKeyModalOpen(true)}
                title={`Apify Key Pool (${activeKeyInfo?.total ?? 1} keys)`}
                aria-label="Manage Apify Keys"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#F3F4F6] text-[#1D1E22] transition hover:bg-[#E7E9EE]"
              >
                <Key className="h-4 w-4" />
              </button>

              {/* Help / Android Contacts Guide Circle */}
              <button
                type="button"
                onClick={() => setShowAndroidGuide(true)}
                title="Android / iOS .vcf Contact Guide"
                aria-label="Contact import guide"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#F3F4F6] text-[#1D1E22] transition hover:bg-[#E7E9EE]"
              >
                <HelpCircle className="h-4 w-4" />
              </button>

              {/* Sync Bell Indicator */}
              <button
                type="button"
                onClick={handleManualSync}
                disabled={isSyncingDb}
                title={
                  syncStatus ||
                  (authUser
                    ? "Sync with Supabase"
                    : isSupabaseConfigured
                    ? "Sign in to sync with Supabase"
                    : "Supabase key not configured yet")
                }
                aria-label="Manual Supabase sync"
                className={`relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition ${
                  syncPulse ? "bg-[#E9F7EF] text-emerald-700" : "bg-[#F3F4F6] text-[#1D1E22] hover:bg-[#E7E9EE]"
                }`}
              >
                <Bell className={`h-4 w-4 ${isSyncingDb ? "animate-pulse" : ""}`} />
                <span
                  className={`absolute top-2 right-2 h-2 w-2 rounded-full ${
                    isSyncingDb || syncPulse
                      ? "animate-ping bg-emerald-500"
                      : authUser
                      ? "bg-emerald-500"
                      : "bg-amber-400"
                  }`}
                />
              </button>

              {/* Sign Out Button */}
              <button
                type="button"
                onClick={handleSignOut}
                title={
                  authUser?.email
                    ? `Signed in as ${authUser.email} — Click to sign out`
                    : "Sign out to /login"
                }
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-[#1D1E22] px-3.5 text-xs font-semibold text-white transition hover:bg-[#2F3137]"
              >
                <LogOut className="h-3.5 w-3.5 text-[#F7D774]" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          </header>

          {/* Automatic Key Rotation Notice */}
          {activeKeyInfo?.keyRotated && (
            <div className="flex items-center gap-2 rounded-2xl bg-[#F7D774]/35 px-4 py-2.5 text-xs font-medium text-[#543F06]">
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span>{activeKeyInfo.rotationMessage}</span>
            </div>
          )}

          {/* Duplicate Blocker / Scrape Summary Toast */}
          {scrapeToast && (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#E9F7EF] px-4 py-2.5 text-xs font-bold text-[#14532D]">
              <span>{scrapeToast}</span>
              <button
                type="button"
                onClick={() => setScrapeToast(null)}
                className="cursor-pointer rounded-full px-2 py-0.5 text-[11px] hover:bg-white/60"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* VIEW 1: OVERVIEW (COMPACT KPI STRIP + COLLAPSIBLE FILTERS + PAGINATED ACTION LIST) */}
          {navView === "overview" && (
            <div ref={bentoGridRef} className="space-y-4 sm:space-y-5">
              {/* TOP 3 EQUAL PASTEL STAT CARDS (Compact 3-col strip on mobile!) */}
              <div className="grid grid-cols-3 gap-2 sm:gap-4">
                {/* Butter Amber Card */}
                <button
                  type="button"
                  onClick={() => {
                    setOverviewFilter(overviewFilter === "pending" ? "all" : "pending");
                    setCurrentPage(1);
                  }}
                  className={`bento-card group flex cursor-pointer flex-col justify-between rounded-2xl bg-[#F7D774] p-3 text-left shadow-2xs ring-1 ring-black/5 transition-all hover:-translate-y-0.5 hover:shadow-md sm:rounded-[22px] sm:p-5 ${
                    overviewFilter === "pending" ? "ring-2 ring-[#1D1E22]" : ""
                  }`}
                >
                  <span className="truncate text-[11px] font-semibold text-[#3B3010] sm:text-xs sm:font-medium">
                    Unsent
                  </span>
                  <div className="mt-2 flex items-end justify-between sm:mt-4">
                    <span className="font-mono text-2xl leading-none font-bold tracking-tight tabular-nums text-[#1D1E22] sm:text-[28px]">
                      {pendingCount}
                    </span>
                    <span className="hidden h-8 w-8 items-center justify-center rounded-full bg-white text-[#1D1E22] shadow-xs transition-transform group-hover:scale-105 sm:flex">
                      <Wallet className="h-4 w-4" />
                    </span>
                  </div>
                </button>

                {/* Powder Blue Card */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setOverviewFilter(overviewFilter === "msg_sent" ? "all" : "msg_sent");
                    setCurrentPage(1);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setOverviewFilter(overviewFilter === "msg_sent" ? "all" : "msg_sent");
                      setCurrentPage(1);
                    }
                  }}
                  className={`bento-card group flex cursor-pointer flex-col justify-between rounded-2xl bg-[#CEDCEB] p-3 text-left shadow-2xs ring-1 ring-black/5 transition-all hover:-translate-y-0.5 hover:shadow-md sm:rounded-[22px] sm:p-5 ${
                    overviewFilter === "msg_sent" ? "ring-2 ring-[#1D1E22]" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[11px] font-semibold text-[#2A3746] sm:text-xs sm:font-medium">
                      Sent
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTimeframe(
                          timeframe === "TODAY" ? "7D" : timeframe === "7D" ? "ALL" : "TODAY"
                        );
                      }}
                      className="cursor-pointer rounded-full bg-white/80 px-1.5 py-0.5 text-[9px] font-bold text-[#1D1E22] sm:hidden"
                      title="Switch timeframe"
                    >
                      {timeframe}
                    </button>
                    <div
                      className="hidden items-center gap-0.5 rounded-full bg-white/70 p-0.5 sm:flex"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(["TODAY", "7D", "ALL"] as const).map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => setTimeframe(tf)}
                          className={`cursor-pointer rounded-full px-2 py-0.5 text-[9px] font-bold transition ${
                            timeframe === tf
                              ? "bg-[#1D1E22] text-white"
                              : "text-slate-600 hover:text-[#1D1E22]"
                          }`}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-2 flex items-end justify-between sm:mt-4">
                    <span className="font-mono text-2xl leading-none font-bold tracking-tight tabular-nums text-[#1D1E22] sm:text-[28px]">
                      {bentoMetrics.timeframeSent}
                    </span>
                    <span className="hidden h-8 w-8 items-center justify-center rounded-full bg-white text-[#1D1E22] shadow-xs transition-transform group-hover:scale-105 sm:flex">
                      <Send className="h-4 w-4" />
                    </span>
                  </div>
                </div>

                {/* Soft Lavender Card */}
                <button
                  type="button"
                  onClick={() => {
                    setOverviewFilter(overviewFilter === "replied" ? "all" : "replied");
                    setCurrentPage(1);
                  }}
                  className={`bento-card group flex cursor-pointer flex-col justify-between rounded-2xl bg-[#E2D8EB] p-3 text-left shadow-2xs ring-1 ring-black/5 transition-all hover:-translate-y-0.5 hover:shadow-md sm:rounded-[22px] sm:p-5 ${
                    overviewFilter === "replied" ? "ring-2 ring-[#1D1E22]" : ""
                  }`}
                >
                  <span className="truncate text-[11px] font-semibold text-[#392D47] sm:text-xs sm:font-medium">
                    Replied
                  </span>
                  <div className="mt-2 flex items-end justify-between sm:mt-4">
                    <span className="font-mono text-2xl leading-none font-bold tracking-tight tabular-nums text-[#1D1E22] sm:text-[28px]">
                      {bentoMetrics.replied}
                    </span>
                    <span className="hidden h-8 w-8 items-center justify-center rounded-full bg-white text-[#1D1E22] shadow-xs transition-transform group-hover:scale-105 sm:flex">
                      <MessageSquare className="h-4 w-4" />
                    </span>
                  </div>
                </button>
              </div>

              {/* MAIN OUTREACH ACTION QUEUE (FOCUS MODE / LIST VIEW) */}
              <section className="space-y-2.5 pt-0.5 sm:space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <h2 className="text-base font-bold tracking-tight text-[#1D1E22]">
                      Outreach Queue
                    </h2>
                    <span className="font-mono text-xs font-semibold tabular-nums text-slate-400">
                      {queueViewMode === "focus" ? `${focusQueueLeads.length} pending` : filteredLeads.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Focus Mode | List View Segmented Switcher */}
                    <div
                      role="tablist"
                      aria-label="Queue display mode"
                      className="inline-flex rounded-full bg-[#F3F4F6] p-0.5 text-[11px] font-bold"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={queueViewMode === "focus"}
                        onClick={() => setQueueViewMode("focus")}
                        className={`cursor-pointer rounded-full px-3 py-1 transition ${
                          queueViewMode === "focus"
                            ? "bg-[#1D1E22] text-white"
                            : "text-slate-600 hover:text-[#1D1E22]"
                        }`}
                      >
                        Focus Mode
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={queueViewMode === "list"}
                        onClick={() => setQueueViewMode("list")}
                        className={`cursor-pointer rounded-full px-3 py-1 transition ${
                          queueViewMode === "list"
                            ? "bg-[#1D1E22] text-white"
                            : "text-slate-600 hover:text-[#1D1E22]"
                        }`}
                      >
                        List View
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setNavView("pipeline")}
                      className="hidden cursor-pointer rounded-full border border-[#E5E7EB] px-3 py-1 text-xs font-semibold text-[#1D1E22] transition hover:bg-[#F3F4F6] sm:inline-flex"
                    >
                      Full Pipeline →
                    </button>
                  </div>
                </div>

                {/* Compact Search + Single Collapsible Filters Trigger */}
                <div className="flex items-center gap-2">
                  <div className="relative min-w-0 flex-1 sm:max-w-xs">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={tableFilter}
                      onChange={(e) => {
                        setTableFilter(e.target.value);
                        setCurrentPage(1);
                      }}
                      placeholder="Search #serial, name or phone..."
                      aria-label="Search leads by serial number, business name or phone"
                      className="min-h-[38px] w-full rounded-full bg-[#F3F4F6] py-1.5 pr-8 pl-8 text-base font-medium text-[#1D1E22] placeholder-slate-400 outline-none focus:ring-1 focus:ring-[#1D1E22]/25 sm:text-xs"
                    />
                    {tableFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          setTableFilter("");
                          setCurrentPage(1);
                        }}
                        aria-label="Clear search"
                        className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-slate-400 hover:bg-white hover:text-[#1D1E22]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowQueueFilters((v) => !v)}
                    aria-expanded={showQueueFilters}
                    className={`inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      showQueueFilters || overviewCityFilter !== "all" || sortByOpportunity
                        ? "bg-[#1D1E22] text-white"
                        : "bg-[#F3F4F6] text-[#1D1E22] hover:bg-[#E7E9EE]"
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Filters</span>
                    {(overviewCityFilter !== "all" || sortByOpportunity) && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[#F7D774]" />
                    )}
                  </button>
                </div>

                {/* Collapsible Filter Controls Sheet (City + Opportunity Sort) */}
                {showQueueFilters && (
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-2.5 sm:p-3">
                    <select
                      value={overviewCityFilter}
                      onChange={(e) => {
                        setOverviewCityFilter(e.target.value);
                        setCurrentPage(1);
                      }}
                      aria-label="Filter outreach queue by city"
                      className="min-h-[36px] flex-1 cursor-pointer rounded-full bg-white px-3 py-1.5 text-base font-semibold text-[#1D1E22] ring-1 ring-[#E5E7EB] outline-none sm:flex-none sm:text-xs"
                    >
                      <option value="all">
                        All Cities{overviewCities.length > 0 ? ` (${overviewCities.length})` : ""}
                      </option>
                      {overviewCities.map((city) => (
                        <option key={city} value={city}>
                          {city}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        setSortByOpportunity((v) => !v);
                        setCurrentPage(1);
                      }}
                      className={`min-h-[36px] cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                        sortByOpportunity
                          ? "bg-[#CEDCEB] text-[#1D1E22]"
                          : "bg-white text-slate-600 ring-1 ring-[#E5E7EB] hover:text-[#1D1E22]"
                      }`}
                    >
                      Sort by Opportunity
                    </button>

                    {(overviewCityFilter !== "all" ||
                      sortByOpportunity ||
                      nicheFilter !== "all" ||
                      overviewFilter !== "all" ||
                      tableFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTableFilter("");
                          setOverviewCityFilter("all");
                          setOverviewFilter("all");
                          setNicheFilter("all");
                          setSortByOpportunity(false);
                          setCurrentPage(1);
                        }}
                        className="min-h-[36px] cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                )}

                {/* Single-Line Horizontal Scroll Pill Strips on Mobile (no multi-row wall!) */}
                <div className="space-y-1.5">
                  <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 whitespace-nowrap sm:flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setNicheFilter("all");
                        setCurrentPage(1);
                      }}
                      className={`shrink-0 cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                        nicheFilter === "all"
                          ? "bg-[#1D1E22] text-white"
                          : "bg-[#F3F4F6] text-slate-600 hover:bg-[#E7E9EE]"
                      }`}
                    >
                      All Leads ({nicheCounts.all})
                    </button>
                    {NICHE_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          setNicheFilter(nicheFilter === cat.id ? "all" : cat.id);
                          setCurrentPage(1);
                        }}
                        className={`shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                          nicheFilter === cat.id
                            ? "border-[#1D1E22] bg-[#1D1E22] text-white"
                            : `${cat.badgeClass} opacity-90 hover:opacity-100`
                        }`}
                      >
                        {cat.shortLabel} ({nicheCounts[cat.id]})
                      </button>
                    ))}
                  </div>

                  <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5 whitespace-nowrap sm:flex-wrap">
                    {[
                      { id: "all" as const, label: "All Status" },
                      { id: "pending" as const, label: "Pending" },
                      { id: "msg_sent" as const, label: "Msg Sent" },
                      { id: "followup_due" as const, label: `48h Due (${followUpDueCount})` },
                      { id: "replied" as const, label: "Replied" },
                      { id: "starred" as const, label: "Starred" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setOverviewFilter(tab.id);
                          setCurrentPage(1);
                        }}
                        className={`shrink-0 cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                          overviewFilter === tab.id
                            ? "bg-[#1D1E22] text-white"
                            : tab.id === "followup_due" && followUpDueCount > 0
                            ? "bg-[#F7D774]/60 text-[#3B3010] hover:bg-[#F7D774]"
                            : "bg-[#F3F4F6] text-slate-600 hover:bg-[#E7E9EE]"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Leads Content */}
                {isScraping ? (
                  <div className="space-y-2.5 pt-1">
                    {[1, 2, 3, 4].map((i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded-2xl bg-[#F7F8F9] p-4 animate-pulse"
                      >
                        <div className="flex items-center gap-3">
                          <div className="h-9 w-9 rounded-full bg-slate-200" />
                          <div className="space-y-1.5">
                            <div className="h-3.5 w-40 rounded bg-slate-200" />
                            <div className="h-3 w-28 rounded bg-slate-200" />
                          </div>
                        </div>
                        <div className="h-7 w-24 rounded-full bg-slate-200" />
                      </div>
                    ))}
                  </div>
                ) : leads.length === 0 ? (
                  <div className="rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-7 text-center shadow-2xs sm:rounded-[22px] sm:p-9">
                    <p className="text-sm font-semibold text-[#1D1E22]">No leads in your workspace yet</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Tap <span className="font-semibold text-[#1D1E22]">+ Scrape</span> in the top bar to pull local business contacts into your outreach queue.
                    </p>
                  </div>
                ) : queueViewMode === "focus" ? (
                  <FocusOutreachCard
                    lead={focusCurrent?.lead ?? null}
                    serialNumber={focusCurrent ? focusCurrent.index + 1 : undefined}
                    niche={focusCurrent?.niche ?? "other"}
                    city={
                      focusCurrent
                        ? getLeadCity(focusCurrent.lead) || effectiveLocation || "Local"
                        : effectiveLocation || "Local"
                    }
                    crm={focusCurrent ? getCrmForLead(focusCurrent.lead) : undefined}
                    offerConfig={offerConfig}
                    templateOverride={
                      focusCurrent ? leadTemplateOverrides[focusCurrent.lead.id] : undefined
                    }
                    pendingTotal={focusQueueLeads.length}
                    completedInScope={focusCompletedInScope}
                    scopeTotal={focusScopeList.length}
                    skippedCount={focusSkippedCount}
                    sentToday={bentoMetrics.sentToday}
                    copiedToast={
                      focusCurrent ? focusCopiedId === focusCurrent.lead.id : false
                    }
                    canUndo={focusUndoStack.length > 0}
                    shortcutsDisabled={Boolean(
                      selectedLead ||
                        isOfferDrawerOpen ||
                        isKeyModalOpen ||
                        showAndroidGuide ||
                        mobileNavOpen
                    )}
                    isCalled={focusCurrent ? calledIds.has(focusCurrent.lead.id) : false}
                    isStarred={focusCurrent ? starredIds.has(focusCurrent.lead.id) : false}
                    onToggleStar={toggleStar}
                    onDirectCall={handleDirectCall}
                    onOpenOverride={(lead) => {
                      setOpenDrawerInOverride(true);
                      setSelectedLead(lead);
                    }}
                    onSkip={handleFocusSkip}
                    onCopyPitch={handleFocusCopyPitch}
                    onSendAndMarkSent={handleFocusSendWhatsApp}
                    onUndo={handleFocusUndo}
                    onReviewSkipped={() => setFocusSkippedIds(new Set())}
                    onSwitchToList={() => setQueueViewMode("list")}
                  />
                ) : filteredLeads.length === 0 ? (
                  <div className="rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-8 text-center shadow-2xs sm:rounded-[22px]">
                    <p className="text-sm font-semibold text-[#1D1E22]">No leads match this filter</p>
                    <button
                      type="button"
                      onClick={() => {
                        setTableFilter("");
                        setOverviewCityFilter("all");
                        setOverviewFilter("all");
                        setNicheFilter("all");
                        setCurrentPage(1);
                      }}
                      className="mt-3 cursor-pointer rounded-full bg-[#1D1E22] px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="hidden sm:flex items-center justify-between px-3 pb-1 text-[11px] font-medium text-slate-400">
                      <span>Business</span>
                      <span>Phone · Stage · Action</span>
                    </div>
                    <div className="space-y-2.5">
                      {paginatedLeads.map(({ lead, index, niche }) => {
                        const crm = getCrmForLead(lead);
                        const isSent = Boolean(crm?.msg_sent || openedIds.has(lead.id));
                        const isCalled = calledIds.has(lead.id);
                        const isFollowDue = isFollowUpDue(crm, nowMs);
                        const isStarred = starredIds.has(lead.id);
                        const nicheMeta = getNicheMeta(niche);
                        const telUrl = buildTelUrl(lead.phone, lead.whatsappPhone);
                        const serialNumber = index + 1;
                        const serialCode = `#${String(serialNumber).padStart(2, "0")}`;
                        const serialName = buildSequentialContactName(
                          lead.title,
                          effectiveLocation,
                          serialNumber
                        );
                        const override = leadTemplateOverrides[lead.id];
                        const hasOverride = Boolean(override);
                        const outreachResolution = resolveLeadOutreach(
                          niche,
                          offerConfig,
                          offerConfig.activeCategoryMessageMode === "cold" ? "cold" : "initial",
                          override
                        );
                        const outreachSignal =
                          niche === "hospitality" && outreachResolution.presetId !== "smart_qr"
                            ? "Menu & Review QR"
                            : "All-in-One QR";

                        return (
                          <div
                            key={lead.id}
                            onClick={() => {
                              setOpenDrawerInOverride(false);
                              setSelectedLead(lead);
                            }}
                            className="lead-row group flex cursor-pointer flex-col gap-3 rounded-2xl border border-[#ECEEF2] bg-white p-3.5 shadow-[0_1px_3px_rgba(18,22,28,0.03)] transition hover:border-[#D5D9E0] hover:bg-[#FAFBFB] sm:flex-row sm:items-center sm:justify-between sm:px-4"
                          >
                            {/* Line 1: Serial Badge + Business Name + Category / QR Badge + Star */}
                            <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                              <div
                                className="mt-0.5 flex h-9 min-w-[38px] shrink-0 items-center justify-center rounded-full bg-[#CEDCEB] px-1.5 font-mono text-xs font-bold tabular-nums text-[#1D1E22] sm:mt-0"
                                title={serialName}
                              >
                                {serialCode}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="truncate text-sm font-semibold text-[#1D1E22]">
                                    {lead.title}
                                  </p>

                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleStar(lead.id);
                                    }}
                                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-300 transition hover:bg-[#F3F4F6] hover:text-amber-400 sm:hidden"
                                    title={isStarred ? "Unstar lead" : "Star lead"}
                                  >
                                    <Star
                                      className={`h-4 w-4 ${
                                        isStarred ? "fill-amber-400 text-amber-400" : ""
                                      }`}
                                    />
                                  </button>
                                </div>

                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${nicheMeta.badgeClass}`}
                                  >
                                    {nicheMeta.shortLabel}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                      outreachSignal === "Menu & Review QR"
                                        ? "border-[#F2E6CA] bg-[#FFFBEB] text-[#92400E]"
                                        : "border-[#E0E7FF] bg-[#EEF2FF] text-[#3730A3]"
                                    }`}
                                    title={`Auto outreach mode: ${outreachSignal}`}
                                  >
                                    {outreachSignal}
                                  </span>
                                  {hasOverride && (
                                    <span className="shrink-0 rounded-full bg-[#F7D774] px-2 py-0.5 text-[10px] font-bold text-[#1D1E22]">
                                      Overridden
                                    </span>
                                  )}
                                  {isFollowDue && (
                                    <span className="shrink-0 rounded-full bg-[#F7D774] px-2 py-0.5 text-[10px] font-bold text-[#1D1E22]">
                                      48h Due
                                    </span>
                                  )}
                                  {typeof lead.rating === "number" && (() => {
                                    const rev = formatReviewCount(lead.reviewsCount);
                                    return (
                                      <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap font-mono text-[11px] font-semibold tabular-nums text-amber-600">
                                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                        {lead.rating.toFixed(1)}
                                        {rev && <span className="text-slate-400">({rev})</span>}
                                      </span>
                                    );
                                  })()}
                                </div>

                                <div className="mt-0.5 truncate text-[11px] text-slate-400">
                                  {serialName}
                                </div>
                              </div>
                            </div>

                            {/* Line 2 & 3: Phone + Stage Pills + Full-Tap Actions */}
                            <div
                              className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                                <div className="flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-[#1D1E22]">
                                  <span>{lead.phone}</span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyPhone(lead)}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-[#F3F4F6] hover:text-[#1D1E22]"
                                    title="Copy phone"
                                  >
                                    {copiedId === lead.id ? (
                                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>

                                <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto sm:flex-wrap">
                                  {!isSent && (
                                    <span className="shrink-0 rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                      Pending
                                    </span>
                                  )}
                                  {ROW_STAGE_PILLS.map((pill) => {
                                    const active =
                                      pill.key === "msg_sent" ? isSent : Boolean(crm?.[pill.key]);
                                    return (
                                      <button
                                        key={pill.key}
                                        type="button"
                                        onClick={() => handleToggleStage(lead, pill.key)}
                                        className={`shrink-0 cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-bold transition-all active:scale-95 ${
                                          active
                                            ? pill.activeCls
                                            : "bg-[#F3F4F6] text-slate-500 hover:bg-[#E7E9EE] hover:text-[#1D1E22]"
                                        }`}
                                        title={`Toggle ${pill.label}`}
                                      >
                                        {pill.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="grid grid-cols-3 gap-2 sm:flex sm:items-center sm:gap-1.5">
                                <a
                                  href={telUrl}
                                  onClick={() => handleDirectCall(lead)}
                                  className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition active:scale-95 sm:min-h-0 sm:text-[11px] ${
                                    isCalled
                                      ? "bg-[#E9F7EF] text-[#14532D] ring-1 ring-[#14532D]/20"
                                      : "bg-[#F3F4F6] text-[#1D1E22] hover:bg-[#E7E9EE]"
                                  }`}
                                  title={`Call ${lead.phone}`}
                                >
                                  <PhoneCall className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                                  {isCalled ? "Called" : "Call"}
                                </a>

                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(lead, "desktop")}
                                  className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-bold transition active:scale-95 sm:min-h-0 sm:px-3.5 sm:text-[11px] ${
                                    isSent
                                      ? "bg-[#E9F7EF] text-[#14532D]"
                                      : "bg-[#1D1E22] text-white hover:bg-[#141518]"
                                  }`}
                                  title={isSent ? "Open WhatsApp again" : "Open WhatsApp & sync"}
                                  aria-label={isSent ? "Sent via WhatsApp" : "Send WhatsApp message"}
                                >
                                  <ExternalLink className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" />
                                  <span>{isSent ? "Sent" : "WhatsApp"}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenDrawerInOverride(true);
                                    setSelectedLead(lead);
                                  }}
                                  className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition active:scale-95 sm:min-h-0 sm:text-[11px] ${
                                    hasOverride
                                      ? "bg-[#F7D774] text-[#1D1E22]"
                                      : "bg-[#F3F4F6] text-slate-600 hover:bg-[#E7E9EE] hover:text-[#1D1E22]"
                                  }`}
                                  title={
                                    hasOverride
                                      ? "Custom template override active — click to edit or reset to Auto"
                                      : "Override Category Template for this lead"
                                  }
                                >
                                  <SlidersHorizontal className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                                  {hasOverride ? "Overridden" : "Override"}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => toggleStar(lead.id)}
                                  className="hidden cursor-pointer rounded-full p-1 text-slate-300 transition hover:bg-[#F3F4F6] hover:text-amber-400 sm:inline-flex"
                                  title={isStarred ? "Unstar lead" : "Star lead"}
                                >
                                  <Star
                                    className={`h-4 w-4 ${
                                      isStarred ? "fill-amber-400 text-amber-400" : ""
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Pagination Controls + Pipeline Shortcut */}
                    <div className="mt-3 flex flex-col gap-2.5 border-t border-[#F1F3F5] pt-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 sm:justify-start sm:gap-3">
                        <span className="font-mono font-semibold tabular-nums text-[#1D1E22]">
                          Showing {pageStart + 1}–{Math.min(pageStart + LEADS_PER_PAGE, filteredLeads.length)} of{" "}
                          {filteredLeads.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => setNavView("pipeline")}
                          className="cursor-pointer font-semibold text-[#1D1E22] underline underline-offset-2 hover:opacity-75"
                        >
                          View all in Pipeline List
                        </button>
                      </div>

                      {totalPages > 1 && (
                        <div className="flex flex-wrap items-center justify-between gap-1 sm:justify-end">
                          <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
                            className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full bg-[#F3F4F6] px-3 py-1 text-xs font-semibold text-[#1D1E22] transition hover:bg-[#E7E9EE] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Prev
                          </button>

                          <div className="flex items-center gap-1">
                            {Array.from({ length: totalPages }, (_, i) => i + 1)
                              .filter(
                                (p) =>
                                  p === 1 ||
                                  p === totalPages ||
                                  Math.abs(p - safePage) <= 1
                              )
                              .map((p, idx, arr) => (
                                <React.Fragment key={p}>
                                  {idx > 0 && arr[idx - 1] !== p - 1 && (
                                    <span className="px-1 text-xs text-slate-400">…</span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setCurrentPage(p)}
                                    className={`h-8 min-w-8 cursor-pointer rounded-full px-2 font-mono text-xs font-bold tabular-nums transition sm:h-7 sm:min-w-7 ${
                                      safePage === p
                                        ? "bg-[#1D1E22] text-white"
                                        : "bg-[#F3F4F6] text-slate-600 hover:bg-[#E7E9EE]"
                                    }`}
                                  >
                                    {p}
                                  </button>
                                </React.Fragment>
                              ))}
                          </div>

                          <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setCurrentPage(Math.min(totalPages, safePage + 1))}
                            className="inline-flex min-h-[34px] cursor-pointer items-center gap-1 rounded-full bg-[#F3F4F6] px-3 py-1 text-xs font-semibold text-[#1D1E22] transition hover:bg-[#E7E9EE] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0"
                          >
                            Next
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            </div>
          )}

        {/* VIEW 2: FULL PIPELINE LIST */}
        {navView === "pipeline" && (
          <div className="space-y-5">
            {/* Pipeline Filters Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-[#ECEEF2] bg-[#F7F8F9] p-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: "all" as const, label: "All", count: crmCounts.all },
                  { id: "ready" as const, label: "Ready", count: crmCounts.ready },
                  { id: "follow_up" as const, label: "Follow-up 3d+", count: crmCounts.follow_up },
                  { id: "active_replies" as const, label: "Replied", count: crmCounts.active_replies },
                  { id: "in_production" as const, label: "In Progress", count: crmCounts.in_production },
                  { id: "completed" as const, label: "Delivered", count: crmCounts.completed },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCrmStatusFilter(tab.id)}
                    className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      crmStatusFilter === tab.id
                        ? "bg-[#1D1E22] text-white"
                        : "bg-white text-slate-600 hover:text-[#1D1E22]"
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto">
                <div className="relative min-w-[180px] flex-1 sm:flex-none sm:w-48">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={crmSearch}
                    onChange={(e) => setCrmSearch(e.target.value)}
                    placeholder="Search pipeline..."
                    aria-label="Search pipeline leads"
                    className="min-h-[36px] w-full rounded-full bg-white py-1.5 pr-7 pl-8 text-base font-medium text-[#1D1E22] placeholder-slate-400 outline-none sm:min-h-0 sm:text-xs"
                  />
                  {crmSearch && (
                    <button
                      type="button"
                      onClick={() => setCrmSearch("")}
                      aria-label="Clear pipeline search"
                      className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded-full p-0.5 text-slate-400 hover:text-[#1D1E22]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <select
                  value={crmCityFilter}
                  onChange={(e) => setCrmCityFilter(e.target.value)}
                  aria-label="Filter pipeline by city"
                  className="rounded-full bg-white px-3.5 py-1.5 text-base font-semibold text-[#1D1E22] outline-none sm:text-xs"
                >
                  <option value="all">All Cities ({crmLeads.length})</option>
                  {crmCities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={crmSortMode}
                  onChange={(e) => setCrmSortMode(e.target.value as "recent" | "progress")}
                  className="rounded-full bg-white px-3.5 py-1.5 text-base font-semibold text-[#1D1E22] outline-none sm:text-xs"
                >
                  <option value="recent">Sort: Recent</option>
                  <option value="progress">Sort: Progress</option>
                </select>

                <button
                  type="button"
                  onClick={() => exportCSV(filteredCRMLeads, `leadflow-${crmCityFilter}.csv`)}
                  disabled={filteredCRMLeads.length === 0}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#1D1E22] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                >
                  <FileDown className="h-3.5 w-3.5" /> Export CSV
                </button>
              </div>
            </div>

            <CRMTable
              leads={filteredCRMLeads}
              pitchTemplate={pitchTemplate}
              offerConfig={offerConfig}
              leadTemplateOverrides={leadTemplateOverrides}
              onUpdateLead={(id, patch) => handleUpdateCRMLead(id, patch)}
              onSynced={triggerSyncPulse}
            />
          </div>
        )}

        {/* VIEW 3: CITY & SERVICE WIN-RATE ANALYTICS */}
        {navView === "analytics" && (
          <div className="space-y-6">
            {/* Pipeline & Revenue Summary Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-[20px] bg-[#F7D774] p-5 space-y-1.5">
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#3B3010]">
                  <IndianRupee className="h-3.5 w-3.5" /> Closed Won Revenue
                </span>
                <p className="font-mono text-2xl font-bold tabular-nums text-[#1D1E22]">
                  ₹{analytics.totalRevenueWon.toLocaleString("en-IN")}
                </p>
                <p className="text-[11px] font-medium text-[#3B3010]/75 tabular-nums">
                  From {analytics.wonCount} delivered deals
                </p>
              </div>

              <div className="rounded-[20px] bg-[#CEDCEB] p-5 space-y-1.5">
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#2A3746]">
                  <TrendingUp className="h-3.5 w-3.5" /> Active Pipeline Value
                </span>
                <p className="font-mono text-2xl font-bold tabular-nums text-[#1D1E22]">
                  ₹{analytics.activePipelineRevenue.toLocaleString("en-IN")}
                </p>
                <p className="text-[11px] font-medium text-[#2A3746]/75 tabular-nums">
                  {analytics.activeCount} deals in demo / progress
                </p>
              </div>

              <div className="rounded-[20px] bg-[#E2D8EB] p-5 space-y-1.5">
                <span className="text-xs font-medium text-[#392D47]">Tracked Cities &amp; Niches</span>
                <p className="font-mono text-2xl font-bold tabular-nums text-[#1D1E22]">
                  {analytics.cityStats.length} Cities · {analytics.serviceStats.length} Offers
                </p>
                <p className="text-[11px] font-medium text-[#392D47]/75">
                  Synced live from notes &amp; pipeline stages
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* City-by-City Performance */}
              <div className="rounded-[22px] border border-[#ECEEF2] bg-[#FAFBFB] p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#1D1E22]">City-by-City Performance</h2>
                {analytics.cityStats.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Scrape and message leads across cities to compare reply and close rates.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {analytics.cityStats.map((c) => (
                      <div
                        key={c.city}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ECEEF2] bg-white p-3.5 text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#1D1E22]">{c.city}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {c.total} leads · {c.sent} sent · {c.replied} replied · {c.delivered} won
                          </p>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px] font-bold tabular-nums">
                          <span className="rounded-full bg-[#E9F7EF] px-2.5 py-1 text-[#14532D]">
                            {c.replyRate}% reply
                          </span>
                          <span className="rounded-full bg-[#F7D774]/50 px-2.5 py-1 text-[#3B3010]">
                            {c.winRate}% win
                          </span>
                          {c.revenue > 0 && (
                            <span className="rounded-full bg-[#1D1E22] px-2.5 py-1 text-white">
                              ₹{c.revenue.toLocaleString("en-IN")}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Service / Niche Performance */}
              <div className="rounded-[22px] border border-[#ECEEF2] bg-[#FAFBFB] p-5 space-y-3">
                <h2 className="text-sm font-bold text-[#1D1E22]">Service &amp; Niche Win Rates</h2>
                {analytics.serviceStats.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Send service pitches and quotes to measure which offer converts best.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {analytics.serviceStats.map((s) => (
                      <div
                        key={s.name}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ECEEF2] bg-white p-3.5 text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#1D1E22]">{s.name}</p>
                          <p className="text-[11px] text-slate-500 tabular-nums">
                            {s.sent} sent · {s.replied} replied · {s.delivered} delivered
                          </p>
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[11px] font-bold tabular-nums">
                          <span className="rounded-full bg-[#E2D8EB] px-2.5 py-1 text-[#392D47]">
                            {s.winRate}% win
                          </span>
                          {s.revenue > 0 && (
                            <span className="rounded-full bg-[#1D1E22] px-2.5 py-1 text-white">
                              ₹{s.revenue.toLocaleString("en-IN")}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* VIEW 4: EXPORTS & SETTINGS */}
        {navView === "settings" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Multi-Service Offer Presets Summary Card */}
            <div className="rounded-[22px] bg-[#E2D8EB]/65 p-5 sm:p-6 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-[#1D1E22]">
                    Multi-Service Offer &amp; Pitch Presets
                  </h2>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#392D47]">
                    Auto-Matched by Niche
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  Cafés &amp; Restaurants auto-load your{" "}
                  <strong>
                    {offerConfig.autoAttachMenuQr && offerConfig.autoAttachSmartQr
                      ? "Combined Hospitality Bundle"
                      : offerConfig.autoAttachMenuQr
                      ? "QR Menu & Menu Redesign"
                      : "All-in-One Smart QR"}
                  </strong>
                  . Hospitals, Salons &amp; other niches auto-load{" "}
                  <strong>
                    {offerConfig.preferCustomNicheTemplate
                      ? "Custom Niche Template"
                      : "All-in-One Smart QR Stand"}
                  </strong>
                  .
                </p>

                <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                  <div className="rounded-2xl bg-white/85 p-3 text-xs">
                    <span className="font-bold text-[#1D1E22]">Menu Redesign + QR</span>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {offerConfig.autoAttachMenuQr ? "Enabled by default" : "Disabled"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white/85 p-3 text-xs">
                    <span className="font-bold text-[#1D1E22]">All-in-One Smart QR</span>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {offerConfig.autoAttachSmartQr ? "Enabled by default" : "Disabled"}
                    </p>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsOfferDrawerOpen(true)}
                className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full bg-[#1D1E22] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#2F3137]"
              >
                <Layers className="h-3.5 w-3.5 text-[#F7D774]" />
                Configure Offer &amp; Pitch Presets
              </button>
            </div>

            {/* Contacts Export & Data Management */}
            <div className="space-y-5">
              <div className="rounded-[22px] bg-[#F7D774]/45 p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#1D1E22]">Export Contacts (.vcf)</h2>
                    <p className="text-xs text-slate-600">
                      Save {leads.length} leads into Apple or Android Contacts before messaging
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAndroidGuide(true)}
                    className="cursor-pointer rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#1D1E22]"
                  >
                    Import Guide
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleTriggerDownload("apple")}
                    disabled={leads.length === 0}
                    className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#1D1E22] py-3 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    <Download className="h-4 w-4" />
                    Apple / Mac (.vcf)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTriggerDownload("android")}
                    disabled={leads.length === 0}
                    className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl bg-white py-3 text-xs font-semibold text-[#1D1E22] shadow-xs disabled:opacity-40"
                  >
                    <Smartphone className="h-4 w-4" />
                    Android / Google (.vcf)
                  </button>
                </div>
              </div>

              <div className="rounded-[22px] bg-[#F3F4F6] p-6 space-y-3">
                <h2 className="text-base font-bold text-[#1D1E22]">Workspace Controls</h2>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsKeyModalOpen(true)}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#1D1E22] px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Key className="h-3.5 w-3.5" /> Manage Apify Key Pool ({activeKeyInfo?.total ?? 1})
                  </button>
                  <button
                    type="button"
                    onClick={handleClearLeads}
                    disabled={leads.length === 0}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-rose-600 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear Scraped Queue
                  </button>
                  <button
                    type="button"
                    onClick={handleClearCRM}
                    disabled={crmLeads.length === 0}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-rose-600 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear Local CRM Cache
                  </button>
                </div>

                {/* Reset / Delete All Saved Leads & Batches */}
                <div className="border-t border-[#E5E7EB] pt-3">
                  {confirmResetAllData ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-3.5">
                      <div>
                        <p className="text-xs font-bold text-rose-800">
                          Delete all saved leads &amp; scrape batches from Supabase + local cache?
                        </p>
                        <p className="mt-0.5 text-[11px] text-rose-700">
                          Resets queue, sent, replied, and batch counters to 0. Agency settings &amp; QR URLs stay intact.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isResettingAllData}
                          onClick={handleResetAllLeadsAndBatches}
                          className="cursor-pointer rounded-full bg-rose-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-rose-700 disabled:opacity-50"
                        >
                          {isResettingAllData ? "Deleting..." : "Yes, Delete Everything"}
                        </button>
                        <button
                          type="button"
                          disabled={isResettingAllData}
                          onClick={() => setConfirmResetAllData(false)}
                          className="cursor-pointer rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-[#E5E7EB] hover:text-[#1D1E22]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#1D1E22]">
                          Reset / Delete All Saved Leads &amp; Batches
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Wipe saved Supabase leads, batch history, and cached lead counters while preserving Agency &amp; QR settings.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setConfirmResetAllData(true)}
                        disabled={leads.length === 0 && crmLeads.length === 0}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-rose-600 ring-1 ring-rose-200 transition hover:bg-rose-50 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Reset All Leads &amp; Batches
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* RIGHT STUDIO PANEL (Desktop Profile + Concise Daily Batch + Batch .vcf) */}
      <aside className="flex w-full shrink-0 flex-col justify-between gap-4 border-t border-[#ECEEF2] bg-[#F2F3F5] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 lg:w-[296px] lg:border-t-0 lg:border-l">
        <div className="space-y-5">
          {/* Desktop Agency Workspace Block (Lives inside Slide-Over Drawer on mobile) */}
          <div className="relative hidden flex-col items-center text-center lg:flex">
            <button
              type="button"
              onClick={() => setIsOfferDrawerOpen(true)}
              aria-label="Open Offer Settings"
              title="Offer & Limit Settings"
              className="absolute top-0 right-0 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-slate-400 transition hover:bg-white hover:text-[#1D1E22]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            <div className="relative mt-1 flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-[#CEDCEB] font-mono text-lg font-extrabold text-[#1D1E22] shadow-xs">
              {String(
                authUser?.user_metadata?.full_name ||
                  initialUser.fullName ||
                  authUser?.email ||
                  initialUser.email ||
                  effectiveLocation ||
                  "LF"
              )
                .trim()
                .slice(0, 2)
                .toUpperCase()}
              <span
                className={`absolute right-0 bottom-0 h-3.5 w-3.5 rounded-full border-2 border-white ${
                  authUser || initialUser.id
                    ? syncPulse
                      ? "animate-pulse bg-emerald-500"
                      : "bg-emerald-500"
                    : "bg-amber-400"
                }`}
              />
            </div>

            <h2 className="mt-3 max-w-full truncate text-sm font-bold text-[#1D1E22]">
              {String(
                authUser?.user_metadata?.full_name ||
                  initialUser.fullName ||
                  effectiveLocation ||
                  "LeadFlow Agency"
              )}
            </h2>
            <p className="mt-0.5 max-w-full truncate text-[11px] font-medium text-slate-400">
              {authUser?.email || initialUser.email || searchQuery || "Local Outreach Workspace"}
            </p>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={handleManualSync}
                disabled={isSyncingDb}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1D1E22] shadow-xs transition hover:bg-[#FAFBFB]"
                title={authUser || initialUser.id ? "Click to sync with Supabase" : "Click to sign in"}
              >
                <CheckCircle2
                  className={`h-3.5 w-3.5 ${
                    authUser || initialUser.id ? "text-emerald-500" : "text-amber-500"
                  }`}
                />
                <span className="max-w-[140px] truncate">
                  {syncStatus ||
                    (isSyncingDb
                      ? "Syncing..."
                      : authUser || initialUser.id
                      ? "Cloud Synced"
                      : isSupabaseConfigured
                      ? "Sign In to Sync"
                      : "Local Mode")}
                </span>
                <ChevronDown className="h-3 w-3 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#D8DBE0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:bg-[#FAFBFB] hover:text-[#1D1E22]"
                title="Sign out"
              >
                <LogOut className="h-3 w-3" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>

          {/* Daily Batch Schedule Section */}
          <div className="space-y-3.5 rounded-2xl border border-[#E6E8EC] bg-white/90 p-4 shadow-2xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#1D1E22]">Daily Batch</h3>
              <button
                type="button"
                onClick={() => setIsOfferDrawerOpen(true)}
                className="cursor-pointer rounded-full border border-[#D8DBE0] bg-white px-3 py-1 text-[11px] font-semibold text-[#1D1E22] transition hover:bg-[#FAFBFB]"
              >
                Limits
              </button>
            </div>

            {/* 5-Pill Batch Strip (Dark pill marks active batch) */}
            <div className="grid grid-cols-5 gap-1.5 rounded-xl bg-[#F7F8F9] p-1.5 text-center">
              {[1, 2, 3, 4, 5].map((bNum) => {
                const isActive = bNum === activeBatchNum;
                return (
                  <div
                    key={bNum}
                    className={`flex flex-col items-center rounded-xl py-1.5 font-mono transition ${
                      isActive ? "bg-[#1D1E22] text-white shadow-xs" : "text-slate-500"
                    }`}
                  >
                    <span className="text-[9px] font-semibold uppercase opacity-70">B</span>
                    <span className="text-xs font-bold tabular-nums">{bNum}</span>
                  </div>
                );
              })}
            </div>

            {/* Daily Limit Progress */}
            <div className="space-y-1.5 px-1">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                <span>
                  Batch {activeBatchNum} of {totalBatches} ({batchSize}/batch)
                </span>
                <span className="font-mono font-bold text-[#1D1E22] tabular-nums">
                  {bentoMetrics.timeframeSent} / {dailyLimit}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white">
                <div
                  className="h-full rounded-full bg-[#1D1E22] transition-all duration-500"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((bentoMetrics.timeframeSent / Math.max(1, dailyLimit)) * 100)
                    )}%`,
                  }}
                />
              </div>
              <p className="text-[11px] font-medium text-slate-500">
                {nextBatchLeads.length > 0
                  ? `${nextBatchLeads.length} unsent in current batch`
                  : "Current batch complete"}
              </p>
            </div>
          </div>

          {/* Batch Export Strip (Only shown when leads exist — zero duplicate Scrape CTA) */}
          {(nextBatchLeads.length > 0 || leads.length > 0) && (
            <div className="space-y-2">
              {nextBatchLeads.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedLead(nextBatchLeads[0])}
                  className="hidden w-full cursor-pointer rounded-full bg-[#222428] py-2.5 text-xs font-semibold text-white transition hover:bg-[#141518] active:scale-[0.98] lg:block"
                >
                  Send Next Pitch
                </button>
              )}

              {leads.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportActiveBatchVcf("apple")}
                    className="flex min-h-[38px] cursor-pointer items-center justify-center gap-1 rounded-full border border-[#D8DBE0] bg-white py-1.5 text-[11px] font-semibold text-[#1D1E22] transition hover:bg-[#FAFBFB]"
                    title="Export active/filtered batch as Apple .vcf"
                  >
                    <Download className="h-3 w-3" />
                    <span>Apple .vcf ({filteredLeads.length || leads.length})</span>
                    {downloadSuccessPlatform === "apple" && (
                      <Check className="h-3 w-3 text-emerald-600" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportActiveBatchVcf("android")}
                    className="flex min-h-[38px] cursor-pointer items-center justify-center gap-1 rounded-full border border-[#D8DBE0] bg-white py-1.5 text-[11px] font-semibold text-[#1D1E22] transition hover:bg-[#FAFBFB]"
                    title="Export active/filtered batch as Android .vcf"
                  >
                    <Smartphone className="h-3 w-3" />
                    <span>Android .vcf</span>
                    {downloadSuccessPlatform === "android" && (
                      <Check className="h-3 w-3 text-emerald-600" />
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
      </div>

      {/* INTERACTIVE PITCH & DETAILS DRAWER (Lazy loaded only when opened) */}
      {Boolean(selectedLead) && (
        <LeadDrawer
          key={`${selectedLead?.id ?? "none"}-${openDrawerInOverride ? "ovr" : "auto"}`}
          lead={selectedLead}
          serialName={selectedLeadSerial}
          nicheCategory={selectedLead ? getLeadNiche(selectedLead) : "other"}
          crmLead={selectedLeadCrm}
          location={selectedLead ? getLeadCity(selectedLead) || effectiveLocation : effectiveLocation}
          offerConfig={offerConfig}
          templateOverride={selectedLead ? leadTemplateOverrides[selectedLead.id] : undefined}
          initialOverrideOpen={openDrawerInOverride}
          defaultScriptStage={
            offerConfig.activeCategoryMessageMode === "cold" ? "cold" : "initial"
          }
          isStarred={selectedLead ? starredIds.has(selectedLead.id) : false}
          isCalled={selectedLead ? calledIds.has(selectedLead.id) : false}
          isFollowUpDueLead={selectedLead ? isFollowUpDue(selectedLeadCrm, nowMs) : false}
          onToggleStar={toggleStar}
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
            setSelectedLead(null);
            setOpenDrawerInOverride(false);
          }}
          onToggleStage={handleToggleStage}
          onSaveNotes={handleSaveNotes}
          onSendWhatsApp={handleSendWhatsApp}
          onSendQuote={handleSendQuote}
        />
      )}

      {/* OFFER & PITCH SETTINGS DRAWER (Lazy loaded only when opened) */}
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
              if (r.ok) triggerSyncPulse();
              return r.ok;
            });
          }}
          onBatchSettingsChange={(nextDaily, nextBatch) => {
            setDailyLimit(nextDaily);
            setBatchSize(nextBatch);
            saveAgencySettingsToSupabase(offerConfig, nextDaily, nextBatch).then((r) => {
              if (r.ok) triggerSyncPulse();
            });
          }}
        />
      )}

      {/* MODALS (Lazy loaded only when opened) */}
      {isScrapeModalOpen && (
        <ScrapeModal
          open={isScrapeModalOpen}
          onClose={() => setIsScrapeModalOpen(false)}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          recentSearches={recentSearches}
          selectedScrapeNiche={selectedScrapeNiche}
          setSelectedScrapeNiche={setSelectedScrapeNiche}
          maxResults={maxResults}
          setMaxResults={setMaxResults}
          effectiveLocation={effectiveLocation}
          locationOverride={locationOverride}
          setLocationOverride={setLocationOverride}
          pitchTemplate={pitchTemplate}
          setPitchTemplate={setPitchTemplate}
          onInsertVariable={(t) =>
            setPitchTemplate((prev) => (prev.includes(t) ? prev : `${prev.trim()} ${t}`))
          }
          isScraping={isScraping}
          errorMessage={errorMessage}
          onSubmit={handleRunScraper}
          onOpenKeyModal={() => setIsKeyModalOpen(true)}
          onOpenOfferSettings={() => setIsOfferDrawerOpen(true)}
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
          onRemoveCustomKey={handleRemoveCustomKey}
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
                  setActiveKeyInfo((prev) => ({
                    index: 0,
                    masked: data.keys?.[0]?.maskedToken || "ENV KEY",
                    total: Math.max(data.totalConfigured ?? 1, 1),
                    keyRotated: prev?.keyRotated,
                    rotationMessage: prev?.rotationMessage,
                  }));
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

      {showAndroidGuide && (
        <AndroidGuideModal open={showAndroidGuide} onClose={() => setShowAndroidGuide(false)} />
      )}
    </div>
  );
}
