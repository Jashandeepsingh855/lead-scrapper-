"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  Key,
  LayoutGrid,
  ListChecks,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type { ScrapedLead, ScrapeResponseBody, VcfPlatform } from "@/lib/types";
import type { CRMCheckField, CRMLead, CRMStatusFilter } from "@/lib/crm-types";
import {
  buildSequentialContactName,
  downloadVcf,
  extractLocationFromQuery,
} from "@/lib/vcf";
import {
  buildWhatsAppDesktopUrl,
  buildWhatsAppWebUrl,
  renderPitchMessage,
} from "@/lib/whatsapp";
import {
  appendLeadsToSheet,
  buildLeadNotes,
  exportCSV,
  filterByStatus,
  scrapedToCRM,
  sortByLastUpdated,
  syncLeadToSheet,
} from "@/lib/crm";
import CRMTable from "@/components/CRMTable";
import LeadDrawer from "@/components/LeadDrawer";
import {
  AndroidGuideModal,
  KeyPoolModal,
  ScrapeModal,
} from "@/components/DashboardModals";

const DEFAULT_PITCH_TEMPLATE = `Hi {business_name} team! Came across your listing in {location} on Google Maps. Quick question — are you looking to bring in more local customers this month?`;

type NavView = "overview" | "pipeline" | "settings";
type Timeframe = "TODAY" | "7D" | "ALL";
type OverviewFilter = "all" | "pending" | "msg_sent" | "replied" | "demo_sent" | "delivered" | "starred";

const ROW_STAGE_PILLS: { key: CRMCheckField; label: string; activeCls: string }[] = [
  { key: "msg_sent", label: "Msg Sent", activeCls: "bg-[#F1EEFC] text-[#3B2E7E]" },
  { key: "replied", label: "Replied", activeCls: "bg-[#E9F7EF] text-[#14532D]" },
  { key: "demo_sent", label: "Demo", activeCls: "bg-[#FAF4E6] text-[#78350F]" },
  { key: "delivered", label: "Delivered", activeCls: "bg-[#18191C] text-white" },
];

export default function LeadDashboardPage() {
  // Navigation & UI Modals
  const [navView, setNavView] = useState<NavView>("overview");
  const [isScrapeModalOpen, setIsScrapeModalOpen] = useState(false);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [showAndroidGuide, setShowAndroidGuide] = useState(false);
  const [selectedLead, setSelectedLead] = useState<ScrapedLead | null>(null);
  const [showSearchInput, setShowSearchInput] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Scraper & Pitch State
  const [searchQuery, setSearchQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [maxResults, setMaxResults] = useState<number>(20);
  const [locationOverride, setLocationOverride] = useState<string>("");
  const [pitchTemplate, setPitchTemplate] = useState<string>(DEFAULT_PITCH_TEMPLATE);
  const [leads, setLeads] = useState<ScrapedLead[]>([]);
  const [scrapeStats, setScrapeStats] = useState<{ totalRaw: number; filteredOut: number } | null>(null);
  const [isScraping, setIsScraping] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Key Pool State
  const [customKeys, setCustomKeys] = useState<string[]>([]);
  const [keyInputText, setKeyInputText] = useState("");
  const [keyValidationStatus, setKeyValidationStatus] = useState<string | null>(null);
  const [isValidatingKey, setIsValidatingKey] = useState(false);
  const [activeKeyInfo, setActiveKeyInfo] = useState<{
    index: number;
    masked: string;
    total: number;
    keyRotated?: boolean;
    rotationMessage?: string;
  } | null>(null);

  // CRM & Google Sheets State
  const [crmLeads, setCrmLeads] = useState<CRMLead[]>([]);
  const [crmCityFilter, setCrmCityFilter] = useState<string>("all");
  const [crmStatusFilter, setCrmStatusFilter] = useState<CRMStatusFilter>("all");
  const [crmSearch, setCrmSearch] = useState<string>("");
  const [crmSortMode, setCrmSortMode] = useState<"recent" | "progress">("recent");
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [sheetSyncStatus, setSheetSyncStatus] = useState<string | null>(null);
  const [syncPulse, setSyncPulse] = useState(false);

  // Overview Interactions & Persistence
  const [timeframe, setTimeframe] = useState<Timeframe>("TODAY");
  const [tableFilter, setTableFilter] = useState("");
  const [overviewFilter, setOverviewFilter] = useState<OverviewFilter>("all");
  const [openedIds, setOpenedIds] = useState<Set<string>>(new Set());
  const [starredIds, setStarredIds] = useState<Set<string>>(new Set());
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadSuccessPlatform, setDownloadSuccessPlatform] = useState<VcfPlatform | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const [nowMs, setNowMs] = useState(0);

  const bentoGridRef = useRef<HTMLDivElement>(null);

  const triggerSyncPulse = useCallback(() => {
    setSyncPulse(true);
    setTimeout(() => setSyncPulse(false), 1800);
  }, []);

  // Safe client hydration on mount (prevents SSR hydration mismatch)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setIsMounted(true);
      setNowMs(Date.now());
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

        const savedCrm = localStorage.getItem("leadflow_crm_leads");
        if (savedCrm) {
          const parsed = JSON.parse(savedCrm);
          if (Array.isArray(parsed) && parsed.length > 0) setCrmLeads(parsed);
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
      localStorage.setItem("leadflow_starred_ids", JSON.stringify(Array.from(starredIds)));
      localStorage.setItem("leadflow_last_query", searchQuery);
      localStorage.setItem("leadflow_recent_searches", JSON.stringify(recentSearches));
      if (leads.length > 0) localStorage.setItem("leadflow_saved_leads", JSON.stringify(leads));
      if (scrapeStats) localStorage.setItem("leadflow_saved_stats", JSON.stringify(scrapeStats));
      if (crmLeads.length > 0) localStorage.setItem("leadflow_crm_leads", JSON.stringify(crmLeads));
    } catch {}
  }, [isMounted, pitchTemplate, openedIds, starredIds, searchQuery, recentSearches, leads, scrapeStats, crmLeads]);

  // Fetch initial Key Pool & Google Sheet leads
  useEffect(() => {
    fetch("/api/keys")
      .then((res) => res.json())
      .then((data: { totalConfigured?: number; keys?: { maskedToken: string }[] }) => {
        if (data && typeof data.totalConfigured === "number") {
          setActiveKeyInfo((prev) => ({
            index: 0,
            masked: data.keys?.[0]?.maskedToken || "ENV KEY",
            total: Math.max(data.totalConfigured ?? 1, 1),
            keyRotated: prev?.keyRotated,
            rotationMessage: prev?.rotationMessage,
          }));
        }
      })
      .catch(() => {});

    fetch("/api/leads")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.leads && Array.isArray(data.leads) && data.leads.length > 0) {
          setCrmLeads((prev) => {
            const map = new Map<string, CRMLead>();
            prev.forEach((l) => map.set(l.id || l.contact, l));
            (data.leads as CRMLead[]).forEach((l) => {
              const k = l.id || l.contact;
              map.set(k, { ...(map.get(k) || {}), ...l });
            });
            return Array.from(map.values());
          });
        }
      })
      .catch(() => {});
  }, []);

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

  // GSAP Staggered Entrance for Bento Cards & Lead Rows
  useEffect(() => {
    if (!isMounted || navView !== "overview") return;
    gsap.registerPlugin(ScrollTrigger);
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".bento-card",
        { y: 18, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.45, stagger: 0.05, ease: "power3.out", clearProps: "transform" }
      );
      gsap.fromTo(
        ".lead-row",
        { y: 12, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.35,
          stagger: { each: 0.035, amount: 0.35 },
          ease: "power3.out",
          clearProps: "transform",
        }
      );
    }, bentoGridRef);
    return () => ctx.revert();
  }, [isMounted, navView, leads.length, overviewFilter]);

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

  // Filtered Leads for Overview List
  const filteredLeads = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    return leads
      .map((lead, index) => ({ lead, index }))
      .filter(({ lead, index }) => {
        const crm = getCrmForLead(lead);
        const isSent = Boolean(crm?.msg_sent || openedIds.has(lead.id));

        if (overviewFilter === "pending" && isSent) return false;
        if (overviewFilter === "msg_sent" && !isSent) return false;
        if (overviewFilter === "replied" && !crm?.replied) return false;
        if (overviewFilter === "demo_sent" && !crm?.demo_sent) return false;
        if (overviewFilter === "delivered" && !crm?.delivered) return false;
        if (overviewFilter === "starred" && !starredIds.has(lead.id)) return false;

        if (!q) return true;
        const serial = buildSequentialContactName(lead.title, effectiveLocation, index + 1).toLowerCase();
        return (
          serial.includes(q) ||
          lead.title.toLowerCase().includes(q) ||
          lead.phone.toLowerCase().includes(q) ||
          (lead.address?.toLowerCase().includes(q) ?? false) ||
          (lead.category?.toLowerCase().includes(q) ?? false)
        );
      });
  }, [leads, tableFilter, overviewFilter, openedIds, starredIds, effectiveLocation, getCrmForLead]);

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

  // Next Batch of 5 unsent leads
  const nextBatchLeads = useMemo(() => {
    return leads
      .filter((l) => {
        const c = getCrmForLead(l);
        return !c?.msg_sent && !openedIds.has(l.id);
      })
      .slice(0, 5);
  }, [leads, openedIds, getCrmForLead]);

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
    const res = await syncLeadToSheet(fullRecord);
    if (res.ok) triggerSyncPulse();
  }

  async function handleSaveNotes(lead: ScrapedLead, notes: string) {
    const existing = getCrmForLead(lead);
    const patch: Partial<CRMLead> = { notes, last_updated: new Date().toISOString() };
    handleUpdateCRMLead(lead.id, patch, lead);
    const fullRecord: CRMLead = {
      ...(existing || scrapedToCRM(lead, searchQuery)),
      ...patch,
    };
    const res = await syncLeadToSheet(fullRecord);
    if (res.ok) triggerSyncPulse();
  }

  async function handleSendWhatsApp(
    lead: ScrapedLead,
    mode: "desktop" | "web",
    customMessage?: string
  ) {
    const msg =
      customMessage ?? renderPitchMessage(pitchTemplate, lead.title, effectiveLocation, lead);
    const url =
      mode === "desktop"
        ? buildWhatsAppDesktopUrl(lead.whatsappPhone, msg)
        : buildWhatsAppWebUrl(lead.whatsappPhone, msg);

    setOpenedIds((prev) => new Set([...prev, lead.id]));
    const existing = getCrmForLead(lead);
    const now = new Date().toISOString();
    const addressNotes = existing?.notes || buildLeadNotes(lead);

    const record: CRMLead = {
      ...(existing || scrapedToCRM(lead, searchQuery)),
      business_name: lead.title,
      city: effectiveLocation || existing?.city || "Local",
      niche: lead.category || existing?.niche || "Business",
      contact: lead.whatsappPhone || lead.phone,
      msg_sent: true,
      notes: addressNotes,
      msg_sent_at: now,
      last_updated: now,
    };

    handleUpdateCRMLead(lead.id, record, lead);
    syncLeadToSheet(record).then((r) => r.ok && triggerSyncPulse());

    if (mode === "desktop") {
      setTimeout(() => {
        window.location.href = url;
      }, 60);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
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

      setLeads(data.leads);
      setScrapeStats({ totalRaw: data.totalRaw, filteredOut: data.filteredOut });

      if (data.leads.length > 0) {
        const freshCRM = data.leads.map((l) => scrapedToCRM(l, trimmedQuery));
        setCrmLeads((prev) => {
          const ids = new Set(prev.map((p) => p.id));
          const contacts = new Set(prev.map((p) => p.contact));
          const toAdd = freshCRM.filter((x) => !ids.has(x.id) && !contacts.has(x.contact));
          if (toAdd.length > 0) {
            appendLeadsToSheet(toAdd).then(() => triggerSyncPulse());
            setSheetSyncStatus(`Appended ${toAdd.length} leads to Sheet`);
            setTimeout(() => setSheetSyncStatus(null), 4000);
            return [...toAdd, ...prev];
          }
          return prev;
        });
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

      setOpenedIds(new Set());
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

  async function handleManualSheetSync() {
    setIsSyncingSheet(true);
    setSheetSyncStatus(null);
    try {
      const res = await fetch("/api/leads");
      if (!res.ok) throw new Error("Could not reach Google Sheet endpoint");
      const data = await res.json();
      if (data?.leads && Array.isArray(data.leads)) {
        setCrmLeads((prev) => {
          const map = new Map<string, CRMLead>();
          prev.forEach((l) => map.set(l.id || l.contact, l));
          (data.leads as CRMLead[]).forEach((l) => {
            const k = l.id || l.contact;
            map.set(k, { ...(map.get(k) || {}), ...l });
          });
          return Array.from(map.values());
        });
        triggerSyncPulse();
        setSheetSyncStatus(`Synced ${data.leads.length} leads`);
      }
    } catch (err) {
      setSheetSyncStatus(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setIsSyncingSheet(false);
      setTimeout(() => setSheetSyncStatus(null), 3500);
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
    downloadVcf(leads, effectiveLocation, platform);
    setDownloadSuccessPlatform(platform);
    setTimeout(() => setDownloadSuccessPlatform(null), 3500);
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
    if (typeof window !== "undefined" && window.confirm("Clear local CRM cache? Your Google Sheet remains intact.")) {
      setCrmLeads([]);
      try {
        localStorage.removeItem("leadflow_crm_leads");
      } catch {}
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

  // Smooth Bezier curve coordinates driven by real outreach rate
  const curveEndY = useMemo(
    () => Math.round(68 - Math.min(44, bentoMetrics.timeframeRate * 0.44)),
    [bentoMetrics.timeframeRate]
  );

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#18191C] p-2 sm:p-4 flex flex-col lg:flex-row gap-2 sm:gap-3">
      {/* LEFT OBSIDIAN NAVIGATION RAIL (72px wide on desktop, compact top bar on mobile) */}
      <aside className="flex w-full shrink-0 items-center justify-between px-2 py-1.5 lg:sticky lg:top-4 lg:h-[calc(100vh-2rem)] lg:w-[72px] lg:flex-col lg:px-0 lg:pt-4 lg:pb-10">
        {/* Top Warm Cream Brand Mark */}
        <button
          type="button"
          onClick={() => setNavView("overview")}
          className="flex h-10 w-10 lg:h-11 lg:w-11 items-center justify-center rounded-2xl bg-[#F7F3E8] text-[#18191C] shadow-sm transition hover:scale-105"
          title="LeadFlow Overview"
        >
          <Sparkles className="h-4 w-4 lg:h-5 lg:w-5" />
        </button>

        {/* Center View Switcher Icons */}
        <nav className="flex items-center gap-1.5 lg:flex-col lg:gap-3" aria-label="Workspace navigation">
          {[
            { id: "overview" as const, label: "Overview & Scraper", icon: LayoutGrid },
            { id: "pipeline" as const, label: "Pipeline List", icon: ListChecks },
            { id: "settings" as const, label: "Exports & Settings", icon: SlidersHorizontal },
          ].map((item) => {
            const Icon = item.icon;
            const active = navView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setNavView(item.id)}
                title={item.label}
                aria-label={item.label}
                className={`relative flex h-10 w-10 lg:h-11 lg:w-11 cursor-pointer items-center justify-center rounded-2xl transition-all ${
                  active
                    ? "bg-white/15 text-white shadow-inner"
                    : "text-zinc-500 hover:bg-white/5 hover:text-zinc-200"
                }`}
              >
                {active && (
                  <span className="hidden lg:block absolute -left-3.5 h-5 w-1 rounded-r-full bg-[#F7F3E8]" />
                )}
                <Icon className="h-4 w-4 lg:h-5 lg:w-5" />
              </button>
            );
          })}
        </nav>

        {/* Bottom Sync & Key Pool Indicators */}
        <div className="flex items-center gap-2 lg:flex-col lg:gap-3">
          <button
            type="button"
            onClick={() => setIsKeyModalOpen(true)}
            title="Apify Key Pool"
            aria-label="Apify Key Pool"
            className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-2xl text-zinc-400 transition hover:bg-white/10 hover:text-white"
          >
            <Key className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleManualSheetSync}
            title="Google Sheets Live Sync"
            aria-label="Sync Google Sheets"
            className="relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-2xl bg-white/5 text-zinc-300 transition hover:bg-white/10 hover:text-white"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncingSheet ? "animate-spin text-[#B8D4F8]" : ""}`} />
            <span
              className={`absolute top-2 right-2 h-2 w-2 rounded-full ${
                syncPulse ? "animate-ping bg-emerald-400" : "bg-emerald-400"
              }`}
            />
          </button>
        </div>
      </aside>

      {/* MAIN BRIGHT WHITE ROUNDED CANVAS */}
      <main className="flex min-w-0 flex-1 flex-col gap-5 rounded-[22px] bg-white p-4 text-[#18191C] shadow-2xl sm:gap-6 sm:rounded-[28px] sm:p-7 lg:p-8">
        {/* TOP HEADER BAR */}
        <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight text-[#18191C] sm:text-[26px]">
              {navView === "overview"
                ? "Overview"
                : navView === "pipeline"
                ? "Pipeline List"
                : "Exports & Settings"}
            </h1>
            <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
              {searchQuery
                ? `${effectiveLocation ? `${effectiveLocation} · ` : ""}${searchQuery} · `
                : "Local Lead Generation & Outreach · "}
              {leads.length} active scraped · {crmLeads.length} in Sheet
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Expandable Search (⌘K) */}
            {showSearchInput ? (
              <div className="relative flex w-full items-center sm:w-auto">
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={navView === "pipeline" ? crmSearch : tableFilter}
                  onChange={(e) =>
                    navView === "pipeline"
                      ? setCrmSearch(e.target.value)
                      : setTableFilter(e.target.value)
                  }
                  onBlur={() => {
                    if (!(navView === "pipeline" ? crmSearch : tableFilter)) {
                      setShowSearchInput(false);
                    }
                  }}
                  placeholder="Search leads (⌘K)..."
                  className="w-full rounded-full bg-[#F4F5F7] py-2 pr-3 pl-8 text-xs font-medium text-[#18191C] placeholder-slate-400 outline-none ring-1 ring-[#18191C]/15 sm:w-56"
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
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-[#F4F5F7] px-3.5 text-xs font-semibold text-[#18191C] transition hover:bg-[#E8EAEE]"
              >
                <Search className="h-4 w-4" />
                <span className="hidden sm:inline font-mono text-[10px] text-slate-500">⌘K</span>
              </button>
            )}

            {/* Google Sheets Live Sync Badge */}
            <button
              type="button"
              onClick={handleManualSheetSync}
              disabled={isSyncingSheet}
              className={`inline-flex h-10 cursor-pointer items-center gap-2 rounded-full px-3.5 text-xs font-semibold transition ${
                syncPulse
                  ? "bg-[#E9F7EF] text-emerald-900 ring-2 ring-emerald-400/50"
                  : "bg-[#F4F5F7] text-[#18191C] hover:bg-[#E8EAEE]"
              }`}
              title="Click to sync with Google Sheet"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isSyncingSheet || syncPulse ? "animate-pulse bg-emerald-500" : "bg-emerald-500"
                }`}
              />
              <span className="hidden sm:inline">
                {sheetSyncStatus || (isSyncingSheet ? "Syncing..." : "Sheet Live")}
              </span>
            </button>

            {/* Quick Scrape Trigger */}
            <button
              type="button"
              onClick={() => setIsScrapeModalOpen(true)}
              className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-[#18191C] px-4 text-xs font-semibold text-white transition hover:bg-[#2A2C32] active:scale-[0.98]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Quick Scrape</span>
            </button>

            {/* Key Pool Avatar Pill */}
            <button
              type="button"
              onClick={() => setIsKeyModalOpen(true)}
              className="hidden md:inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-[#F4F5F7] pr-3.5 pl-1.5 text-xs font-semibold text-[#18191C] transition hover:bg-[#E8EAEE]"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#18191C] text-[#F7F3E8]">
                <Key className="h-3.5 w-3.5" />
              </span>
              <span className="tabular-nums">{activeKeyInfo?.total ?? 1} Keys</span>
            </button>
          </div>
        </header>

        {/* Automatic Key Rotation Notice */}
        {activeKeyInfo?.keyRotated && (
          <div className="flex items-center gap-2 rounded-2xl bg-[#FAF4E6] px-4 py-2.5 text-xs font-medium text-[#78350F]">
            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
            <span>{activeKeyInfo.rotationMessage}</span>
          </div>
        )}

        {/* VIEW 1: OVERVIEW (BENTO CARDS + BORDERLESS LEADS + OBSIDIAN BATCH CARD) */}
        {navView === "overview" && (
          <div ref={bentoGridRef} className="space-y-6">
            {/* TOP BENTO ROW */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              {/* Left Wide Ice-Blue Card */}
              <div className="xl:col-span-5 flex flex-col">
                <h2 className="mb-2.5 text-sm font-bold tracking-tight text-[#18191C]">
                  Outreach Activity
                </h2>
                <div className="bento-card relative flex flex-1 flex-col justify-between rounded-3xl border border-[#DCE8FA] bg-[#EFF6FF] p-5 sm:p-6 transition-shadow hover:shadow-md">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-3xl font-extrabold tracking-tight tabular-nums text-[#18191C]">
                        {bentoMetrics.timeframeSent} / {bentoMetrics.timeframeDenom}
                        <span className="ml-2 text-base font-semibold text-slate-500">Sent</span>
                      </div>
                      <p className="mt-1 text-xs font-medium text-slate-500">
                        WhatsApp outreach progress ({timeframe.toLowerCase()})
                      </p>
                    </div>
                  </div>

                  {/* Smooth Bezier Sparkline Curve + Floating Tooltip Badge */}
                  <div className="relative my-4 h-24 w-full">
                    <svg
                      viewBox="0 0 280 96"
                      className="h-full w-full overflow-visible"
                      preserveAspectRatio="none"
                    >
                      <defs>
                        <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.24" />
                          <stop offset="100%" stopColor="#60A5FA" stopOpacity="0.01" />
                        </linearGradient>
                      </defs>
                      <line
                        x1="0"
                        y1="72"
                        x2="280"
                        y2="72"
                        stroke="#DBEAFE"
                        strokeDasharray="4 4"
                        strokeWidth="1"
                      />
                      <path
                        d={`M 0,74 C 45,70 72,56 112,60 C 150,64 180,44 218,${curveEndY} C 242,${Math.max(18, curveEndY - 6)} 262,${curveEndY + 2} 280,${curveEndY + 4} L 280,96 L 0,96 Z`}
                        fill="url(#sparkFill)"
                      />
                      <path
                        d={`M 0,74 C 45,70 72,56 112,60 C 150,64 180,44 218,${curveEndY} C 242,${Math.max(18, curveEndY - 6)} 262,${curveEndY + 2} 280,${curveEndY + 4}`}
                        fill="none"
                        stroke="#60A5FA"
                        strokeWidth="2.5"
                        vectorEffect="non-scaling-stroke"
                        strokeLinecap="round"
                      />
                    </svg>

                    {/* Focal Dot + Floating Obsidian Tooltip Pill */}
                    <div
                      className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                      style={{ left: "78%", top: `${(curveEndY / 96) * 100}%` }}
                    >
                      <span className="mb-2 inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#18191C] px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums text-white shadow-md">
                        <TrendingUp className="h-3 w-3 text-[#B8D4F8]" />
                        {bentoMetrics.timeframeRate}% Sent
                      </span>
                      <span className="h-3 w-3 rounded-full border-2 border-white bg-[#3B82F6] shadow-sm" />
                    </div>
                  </div>

                  {/* Timeframe Filter Pills */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      {(["TODAY", "7D", "ALL"] as const).map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          onClick={() => setTimeframe(tf)}
                          className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold tracking-wide transition ${
                            timeframe === tf
                              ? "bg-[#18191C] text-white shadow-xs"
                              : "text-slate-500 hover:bg-white/75 hover:text-[#18191C]"
                          }`}
                        >
                          {tf}
                        </button>
                      ))}
                    </div>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-400">
                      {bentoMetrics.total} total
                    </span>
                  </div>
                </div>
              </div>

              {/* Right 3 Pastel Stat Cards */}
              <div className="xl:col-span-7 flex flex-col">
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 className="text-sm font-bold tracking-tight text-[#18191C]">
                    Your Pipeline
                  </h2>
                  <button
                    type="button"
                    onClick={() => setNavView("pipeline")}
                    className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#18191C]"
                  >
                    Full matrix →
                  </button>
                </div>

                <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                  {/* Soft Lavender Card */}
                  <button
                    type="button"
                    onClick={() => setOverviewFilter(overviewFilter === "msg_sent" ? "all" : "msg_sent")}
                    className={`bento-card group flex cursor-pointer flex-col justify-between rounded-3xl border bg-[#F1EEFC] p-4 sm:p-5 text-left transition-all hover:scale-[1.015] hover:shadow-md ${
                      overviewFilter === "msg_sent" ? "border-[#3B2E7E]/40 ring-2 ring-[#3B2E7E]/15" : "border-[#E3DDFB]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-2xl font-extrabold tabular-nums text-[#18191C]">
                          {bentoMetrics.msgSent}
                        </span>
                        <span className="h-1.5 w-1.5 rounded-full bg-[#3B2E7E]/40" />
                      </div>
                      <p className="mt-1 text-xs font-bold text-[#18191C]/80">Messages Sent</p>
                      <p className="mt-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                        of {bentoMetrics.total} leads
                      </p>
                    </div>
                    <div className="mt-4 sm:mt-5 flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#18191C] text-white transition-transform group-hover:scale-105">
                        <Send className="h-4 w-4" />
                      </span>
                      <span className="rounded-full bg-white/85 px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums text-[#3B2E7E]">
                        +{bentoMetrics.msgRate}%
                      </span>
                    </div>
                  </button>

                  {/* Soft Mint Card */}
                  <button
                    type="button"
                    onClick={() => setOverviewFilter(overviewFilter === "replied" ? "all" : "replied")}
                    className={`bento-card group flex cursor-pointer flex-col justify-between rounded-3xl border bg-[#E9F7EF] p-4 sm:p-5 text-left transition-all hover:scale-[1.015] hover:shadow-md ${
                      overviewFilter === "replied" ? "border-[#14532D]/40 ring-2 ring-[#14532D]/15" : "border-[#D3EFE0]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-2xl font-extrabold tabular-nums text-[#18191C]">
                          {bentoMetrics.replied}
                        </span>
                        <span className="h-1.5 w-1.5 rounded-full bg-[#14532D]/40" />
                      </div>
                      <p className="mt-1 text-xs font-bold text-[#18191C]/80">Replied / Active</p>
                      <p className="mt-0.5 text-[11px] font-medium text-slate-500 tabular-nums">
                        {bentoMetrics.msgSent} contacted
                      </p>
                    </div>
                    <div className="mt-4 sm:mt-5 flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#18191C] text-white transition-transform group-hover:scale-105">
                        <MessageSquare className="h-4 w-4" />
                      </span>
                      <span className="rounded-full bg-white/85 px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums text-[#14532D]">
                        +{bentoMetrics.replyRate}%
                      </span>
                    </div>
                  </button>

                  {/* Soft Warm Cream Card */}
                  <button
                    type="button"
                    onClick={() => setOverviewFilter(overviewFilter === "delivered" ? "all" : "delivered")}
                    className={`bento-card group col-span-2 sm:col-span-1 flex cursor-pointer flex-col justify-between rounded-3xl border bg-[#FAF4E6] p-4 sm:p-5 text-left transition-all hover:scale-[1.015] hover:shadow-md ${
                      overviewFilter === "delivered" ? "border-[#78350F]/40 ring-2 ring-[#78350F]/15" : "border-[#F2E6CA]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-2xl font-extrabold tabular-nums text-[#18191C]">
                          {bentoMetrics.demoOrDelivered}
                        </span>
                        <span className="h-1.5 w-1.5 rounded-full bg-[#78350F]/40" />
                      </div>
                      <p className="mt-1 text-xs font-bold text-[#18191C]/80">Demos &amp; Delivered</p>
                      <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                        Active deals
                      </p>
                    </div>
                    <div className="mt-5 flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#18191C] text-white transition-transform group-hover:scale-105">
                        <CheckCircle2 className="h-4 w-4" />
                      </span>
                      <span className="rounded-full bg-white/85 px-2.5 py-1 font-mono text-[11px] font-bold tabular-nums text-[#78350F]">
                        +{bentoMetrics.convRate}%
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            {/* BOTTOM SPLIT SECTION: CLEAN LEAD ROWS + DARK OBSIDIAN BATCH CARD */}
            <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
              {/* Left / Main Section: Borderless Lead Rows */}
              <section className="xl:col-span-8 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-baseline gap-2.5">
                    <h2 className="text-base font-bold tracking-tight text-[#18191C]">
                      Scraped Leads
                    </h2>
                    <span className="font-mono text-xs font-semibold tabular-nums text-slate-400">
                      {filteredLeads.length} shown
                    </span>
                  </div>

                  {/* Clean Pill Filter Strip */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { id: "all" as const, label: "All" },
                      { id: "pending" as const, label: "Pending" },
                      { id: "msg_sent" as const, label: "Msg Sent" },
                      { id: "replied" as const, label: "Replied" },
                      { id: "starred" as const, label: "Starred" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setOverviewFilter(tab.id)}
                        className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition ${
                          overviewFilter === tab.id
                            ? "bg-[#18191C] text-white"
                            : "bg-[#F4F5F7] text-slate-600 hover:bg-[#E8EAEE] hover:text-[#18191C]"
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
                    {[1, 2, 3, 4, 5].map((i) => (
                      <div key={i} className="flex items-center justify-between rounded-2xl bg-[#F8F9FB] p-4 animate-pulse">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 rounded-full bg-slate-200" />
                          <div className="space-y-1.5">
                            <div className="h-3.5 w-40 rounded bg-slate-200" />
                            <div className="h-3 w-28 rounded bg-slate-200" />
                          </div>
                        </div>
                        <div className="h-8 w-24 rounded-full bg-slate-200" />
                      </div>
                    ))}
                  </div>
                ) : leads.length === 0 ? (
                  <div className="rounded-3xl border border-[#EEF0F4] bg-[#F8F9FB] p-6 sm:p-7">
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3.5">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#18191C] text-[#F7F3E8]">
                          <Compass className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="text-base font-bold tracking-tight text-[#18191C]">
                            Ready to scrape local businesses
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Enter any business niche &amp; city below to start collecting verified WhatsApp numbers.
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Inline Quick Scrape Strip */}
                    <form onSubmit={handleRunScraper} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search any business niche & city..."
                          className="w-full rounded-full border border-[#E5E7EB] bg-white py-2.5 pr-4 pl-10 text-xs font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isScraping || !searchQuery.trim()}
                        className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#18191C] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#2A2C32] disabled:opacity-45"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#B8D4F8]" />
                        Scrape Now
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsScrapeModalOpen(true)}
                        className="cursor-pointer rounded-full bg-white px-4 py-2.5 text-xs font-bold text-[#18191C] ring-1 ring-[#E5E7EB] transition hover:bg-[#F4F5F7]"
                      >
                        Options
                      </button>
                    </form>

                    {/* 3-Step Workflow Strip + Recent Searches */}
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#EAECEF] pt-4">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-500">
                        <span className="rounded-full bg-white px-2.5 py-1 text-[#18191C]">1. Scrape Maps</span>
                        <span>→</span>
                        <span className="rounded-full bg-white px-2.5 py-1 text-[#18191C]">2. Export .vcf</span>
                        <span>→</span>
                        <span className="rounded-full bg-white px-2.5 py-1 text-[#18191C]">3. Pitch &amp; Sync Sheet</span>
                      </div>
                      {recentSearches.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {recentSearches.slice(0, 3).map((prompt) => (
                            <button
                              key={prompt}
                              type="button"
                              onClick={() => {
                                setSearchQuery(prompt);
                                setIsScrapeModalOpen(true);
                              }}
                              className="cursor-pointer rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#18191C] shadow-xs transition hover:bg-[#18191C] hover:text-white"
                            >
                              {prompt}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : filteredLeads.length === 0 ? (
                  <div className="rounded-3xl bg-[#F8F9FB] p-10 text-center">
                    <p className="text-sm font-semibold text-[#18191C]">No leads match this filter</p>
                    <button
                      type="button"
                      onClick={() => {
                        setTableFilter("");
                        setOverviewFilter("all");
                      }}
                      className="mt-3 rounded-full bg-[#18191C] px-4 py-1.5 text-xs font-semibold text-white"
                    >
                      Reset filters
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="hidden sm:flex items-center justify-between px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <span>Business</span>
                      <span>Phone · Pipeline Stage · Action</span>
                    </div>
                    <div className="divide-y divide-[#F1F3F5]">
                    {filteredLeads.map(({ lead, index }) => {
                      const crm = getCrmForLead(lead);
                      const isSent = Boolean(crm?.msg_sent || openedIds.has(lead.id));
                      const isStarred = starredIds.has(lead.id);
                      const serialName = buildSequentialContactName(
                        lead.title,
                        effectiveLocation,
                        index + 1
                      );
                      const monogram = lead.title.trim().slice(0, 2).toUpperCase() || "LD";

                      return (
                        <div
                          key={lead.id}
                          onClick={() => setSelectedLead(lead)}
                          className="lead-row group flex cursor-pointer flex-col gap-3 rounded-2xl px-3 py-3.5 transition-colors hover:bg-[#F8F9FB] sm:flex-row sm:items-center sm:justify-between"
                        >
                          {/* Left: Dark Monogram + Business + Serial */}
                          <div className="flex min-w-0 flex-1 items-center gap-3.5">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#18191C] font-mono text-xs font-bold text-[#F7F3E8]">
                              {monogram}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <p className="truncate text-sm font-bold text-[#18191C]">
                                  {lead.title}
                                </p>
                                {typeof lead.rating === "number" && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-600">
                                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                    {lead.rating.toFixed(1)}
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-[11px] font-medium text-slate-400">
                                {serialName}
                                {lead.category ? ` · ${lead.category}` : ""}
                              </p>
                            </div>
                          </div>

                          {/* Phone + Quick Status Pills + WA + Star */}
                          <div
                            className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {/* Interactive Status Selector Pills */}
                            <div className="flex flex-wrap items-center gap-1">
                              {!isSent && (
                                <span className="rounded-full bg-[#F4F5F7] px-2.5 py-1 text-[10px] font-semibold text-slate-500">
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
                                    className={`cursor-pointer rounded-full px-2.5 py-1 text-[10px] font-bold transition-all active:scale-95 ${
                                      active
                                        ? pill.activeCls
                                        : "bg-[#F4F5F7]/60 text-slate-500 sm:bg-transparent sm:text-slate-400 hover:bg-[#F4F5F7] hover:text-[#18191C]"
                                    }`}
                                    title={`Toggle ${pill.label} & sync to Sheet`}
                                  >
                                    {pill.label}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Phone + Quick WhatsApp + Star */}
                            <div className="flex items-center justify-between gap-2 sm:justify-end">
                              <div className="flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-[#18191C]">
                                <span>{lead.phone}</span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPhone(lead)}
                                  className="rounded-full p-1 text-slate-400 hover:bg-[#E8EAEE] hover:text-[#18191C]"
                                  title="Copy phone"
                                >
                                  {copiedId === lead.id ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSendWhatsApp(lead, "desktop")}
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3.5 py-1.5 text-[11px] font-bold transition active:scale-95 ${
                                    isSent
                                      ? "bg-[#E9F7EF] text-[#14532D]"
                                      : "bg-[#18191C] text-white hover:bg-[#2A2C32]"
                                  }`}
                                  title="Open WhatsApp & sync to Google Sheet"
                                >
                                  <ExternalLink className="h-3 w-3" />
                                  {isSent ? "Sent" : "WA"}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => toggleStar(lead.id)}
                                  className="cursor-pointer rounded-full p-1.5 text-slate-300 transition hover:bg-[#F4F5F7] hover:text-amber-400"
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
                        </div>
                      );
                    })}
                    </div>
                  </div>
                )}
              </section>

              {/* Right Feature Card: High-Contrast Dark Obsidian Quick Outreach & Batch Card */}
              <aside className="xl:col-span-4 lg:sticky lg:top-6">
                <div className="bento-card relative overflow-hidden rounded-3xl bg-[#1E2025] p-6 text-white shadow-xl">
                  {/* Ambient sheen + geometric wireframe accents */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-12 -right-12 h-36 w-36 rounded-full bg-[#B8D4F8]/10 blur-2xl"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-10 -bottom-10 h-44 w-44 rotate-12 rounded-3xl border border-white/10"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-4 -bottom-4 h-32 w-32 rotate-12 rounded-2xl border border-white/10"
                  />

                  <div className="relative z-10 space-y-5">
                    <div>
                      <h3 className="text-xl font-extrabold leading-snug tracking-tight text-white">
                        Outreach{" "}
                        <span className="inline-block -rotate-2 rounded-full bg-[#C7BDF4] px-3 py-0.5 text-sm font-bold text-[#18191C]">
                          Batch of 5
                        </span>{" "}
                        ready to pitch!
                      </h3>
                      <p className="mt-2.5 text-xs leading-relaxed text-zinc-400">
                        {leads.length > 0
                          ? nextBatchLeads.length > 0
                            ? `${nextBatchLeads.length} unsent leads queued next. Every send syncs automatically to Google Sheets.`
                            : "Current scrape batch complete! Run a fresh query to load more leads."
                          : "Scrape Google Maps businesses, export clean .vcf contacts, and message safely."}
                      </p>
                    </div>

                    {/* Batch Preview Chips (Next up to 3 names) */}
                    {nextBatchLeads.length > 0 && (
                      <div className="space-y-1.5 rounded-2xl bg-white/5 p-3">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                          Next in Batch ({nextBatchLeads.length})
                        </span>
                        <div className="space-y-1">
                          {nextBatchLeads.slice(0, 3).map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => setSelectedLead(b)}
                              className="flex w-full cursor-pointer items-center justify-between rounded-xl px-2 py-1 text-left text-xs text-zinc-200 transition hover:bg-white/10"
                            >
                              <span className="truncate font-medium">{b.title}</span>
                              <span className="ml-2 shrink-0 font-mono text-[10px] text-[#B8D4F8]">
                                Pitch →
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Primary Ice-Blue Pill CTA + Secondary Scrape Pill */}
                    <div className="flex flex-wrap items-center gap-2.5">
                      {nextBatchLeads.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setSelectedLead(nextBatchLeads[0])}
                          className="cursor-pointer rounded-full bg-[#B8D4F8] px-5 py-2.5 text-xs font-bold text-[#18191C] transition hover:bg-[#A4C7F5] active:scale-[0.98]"
                        >
                          Send Next Pitch
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setIsScrapeModalOpen(true)}
                          className="cursor-pointer rounded-full bg-[#B8D4F8] px-5 py-2.5 text-xs font-bold text-[#18191C] transition hover:bg-[#A4C7F5] active:scale-[0.98]"
                        >
                          Scrape New Leads
                        </button>
                      )}

                      {nextBatchLeads.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setIsScrapeModalOpen(true)}
                          className="cursor-pointer rounded-full bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/15"
                        >
                          New Scrape
                        </button>
                      )}
                    </div>

                    {/* .vcf Contact Download Section */}
                    {leads.length > 0 && (
                      <div className="border-t border-white/10 pt-4 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-zinc-400">
                          <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                            <Download className="h-3.5 w-3.5 text-[#B8D4F8]" />
                            Download .vcf Contacts
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowAndroidGuide(true)}
                            className="underline decoration-zinc-600 hover:text-white"
                          >
                            Android guide
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleTriggerDownload("apple")}
                            className="flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-white/10 py-2 text-[11px] font-semibold text-white transition hover:bg-white/15"
                          >
                            <span>Apple / Mac</span>
                            {downloadSuccessPlatform === "apple" && (
                              <Check className="h-3 w-3 text-emerald-400" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleTriggerDownload("android")}
                            className="flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-white/10 py-2 text-[11px] font-semibold text-white transition hover:bg-white/15"
                          >
                            <Smartphone className="h-3 w-3 text-[#B8D4F8]" />
                            <span>Android</span>
                            {downloadSuccessPlatform === "android" && (
                              <Check className="h-3 w-3 text-emerald-400" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </aside>
            </div>
          </div>
        )}

        {/* VIEW 2: FULL PIPELINE LIST */}
        {navView === "pipeline" && (
          <div className="space-y-5">
            {/* Pipeline Filters Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-[#F8F9FB] p-4">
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
                        ? "bg-[#18191C] text-white"
                        : "bg-white text-slate-600 hover:text-[#18191C]"
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={crmCityFilter}
                  onChange={(e) => setCrmCityFilter(e.target.value)}
                  className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#18191C] outline-none"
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
                  className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#18191C] outline-none"
                >
                  <option value="recent">Sort: Recent</option>
                  <option value="progress">Sort: Progress</option>
                </select>

                <button
                  type="button"
                  onClick={() => exportCSV(filteredCRMLeads, `leadflow-${crmCityFilter}.csv`)}
                  disabled={filteredCRMLeads.length === 0}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#18191C] px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                >
                  <FileDown className="h-3.5 w-3.5" /> Export CSV
                </button>
              </div>
            </div>

            <CRMTable
              leads={filteredCRMLeads}
              pitchTemplate={pitchTemplate}
              onUpdateLead={(id, patch) => handleUpdateCRMLead(id, patch)}
              onSynced={triggerSyncPulse}
            />
          </div>
        )}

        {/* VIEW 3: EXPORTS & SETTINGS */}
        {navView === "settings" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Pitch Template Card */}
            <div className="rounded-3xl bg-[#F3F7FC] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#18191C]">Default WhatsApp Pitch</h2>
                <div className="flex flex-wrap gap-1.5">
                  {["{business_name}", "{location}", "{phone}"].map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() =>
                        setPitchTemplate((p) => (p.includes(token) ? p : `${p.trim()} ${token}`))
                      }
                      className="rounded-full bg-white px-2.5 py-1 font-mono text-[10px] font-semibold text-[#18191C]"
                    >
                      +{token}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={5}
                value={pitchTemplate}
                onChange={(e) => setPitchTemplate(e.target.value)}
                className="w-full resize-none rounded-2xl border border-[#DCE6F5] bg-white p-4 text-sm leading-relaxed text-[#18191C] outline-none focus:border-[#18191C]"
              />
              <p className="text-xs text-slate-500">
                Saved automatically in your browser and used across Quick Send and Pitch Drawer.
              </p>
            </div>

            {/* Contacts Export & Data Management */}
            <div className="space-y-5">
              <div className="rounded-3xl bg-[#FAF4E6] p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#18191C]">Export Contacts (.vcf)</h2>
                    <p className="text-xs text-slate-600">
                      Save {leads.length} leads into Apple or Android Contacts before messaging
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAndroidGuide(true)}
                    className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-[#18191C]"
                  >
                    Import Guide
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleTriggerDownload("apple")}
                    disabled={leads.length === 0}
                    className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#18191C] py-3 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    <Download className="h-4 w-4" />
                    Apple / Mac (.vcf)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTriggerDownload("android")}
                    disabled={leads.length === 0}
                    className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl bg-white py-3 text-xs font-semibold text-[#18191C] shadow-xs disabled:opacity-40"
                  >
                    <Smartphone className="h-4 w-4" />
                    Android / Google (.vcf)
                  </button>
                </div>
              </div>

              <div className="rounded-3xl bg-[#F4F5F7] p-6 space-y-3">
                <h2 className="text-base font-bold text-[#18191C]">Workspace Controls</h2>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => setIsKeyModalOpen(true)}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#18191C] px-4 py-2 text-xs font-semibold text-white"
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
              </div>
            </div>
          </div>
        )}
      </main>

      {/* INTERACTIVE PITCH & DETAILS DRAWER */}
      <LeadDrawer
        key={selectedLead?.id ?? "none"}
        lead={selectedLead}
        serialName={selectedLeadSerial}
        crmLead={selectedLeadCrm}
        location={effectiveLocation}
        pitchTemplate={pitchTemplate}
        isStarred={selectedLead ? starredIds.has(selectedLead.id) : false}
        onToggleStar={toggleStar}
        onClose={() => setSelectedLead(null)}
        onToggleStage={handleToggleStage}
        onSaveNotes={handleSaveNotes}
        onSendWhatsApp={handleSendWhatsApp}
      />

      {/* MODALS */}
      <ScrapeModal
        open={isScrapeModalOpen}
        onClose={() => setIsScrapeModalOpen(false)}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        recentSearches={recentSearches}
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
      />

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
      />

      <AndroidGuideModal open={showAndroidGuide} onClose={() => setShowAndroidGuide(false)} />
    </div>
  );
}
