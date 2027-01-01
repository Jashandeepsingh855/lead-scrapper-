"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppShell from "@/components/AppShell";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  PhoneCall,
  Plus,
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
} from "@/lib/types";
import type { CRMLead } from "@/lib/crm-types";
import {
  crmToScrapedLead,
  filterLeadsByChannel,
  formatReviewCount,
  isWhatsAppLead,
  scrapedToCRM,
  stripInternalLeadMarkers,
} from "@/lib/crm";
import { deduplicateScrapedLeads } from "@/lib/offers";
import {
  estimateScrapeCostUsd,
  hasRealWebsite,
  MIN_STARS_NUMERIC,
} from "@/lib/apify";
import { buildWhatsAppUniversalUrl, openWhatsAppChat } from "@/lib/whatsapp";
import { downloadVcf } from "@/lib/vcf";
import {
  deleteLeadsFromSupabase,
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  upsertLeadsToSupabase,
  upsertSingleLeadToSupabase,
} from "@/lib/supabase";
import { readStorageJson, STORAGE_KEYS, writeStorageJson } from "@/lib/storage";
import {
  DEFAULT_WA_TEMPLATES,
  getDefaultWhatsAppTemplate,
  loadWhatsAppTemplates,
  renderWhatsAppTemplate,
  saveWhatsAppTemplates,
  WA_TEMPLATE_VARIABLES,
  type SimpleWhatsAppTemplate,
} from "@/lib/wa-templates";

type WaStatus =
  | "new"
  | "ready"
  | "opened"
  | "sent"
  | "replied"
  | "follow_up"
  | "not_interested"
  | "converted";

const WA_STATUS_LABELS: Record<WaStatus, string> = {
  new: "New",
  ready: "Ready to message",
  opened: "Message opened",
  sent: "Message sent",
  replied: "Replied",
  follow_up: "Follow-up due",
  not_interested: "Not interested",
  converted: "Converted",
};

const WA_STATUS_REGEX =
  /\[WA_STATUS:(new|ready|opened|sent|replied|follow_up|not_interested|converted)\]/i;
const FOLLOW_UP_REGEX = /\[FOLLOW_UP:(\d{4}-\d{2}-\d{2})\]/;

function getWaStatus(lead: CRMLead): WaStatus {
  const m = (lead.notes || "").match(WA_STATUS_REGEX);
  const tagStatus = m?.[1]?.toLowerCase() as WaStatus | undefined;
  if (tagStatus && tagStatus !== "new" && tagStatus !== "ready") return tagStatus;
  if (lead.delivered) return "converted";
  if (lead.replied) return "replied";
  if (lead.msg_sent) return "sent";
  return tagStatus ?? "ready";
}

function getFollowUpDate(lead: CRMLead): string {
  const m = (lead.notes || "").match(FOLLOW_UP_REGEX);
  return m?.[1] || "";
}

function stripWaMarkers(notes?: string | null): string {
  return stripInternalLeadMarkers(notes)
    .replace(WA_STATUS_REGEX, "")
    .replace(FOLLOW_UP_REGEX, "")
    .replace(/\s*·\s*·\s*/g, " · ")
    .replace(/^[\s·]+|[\s·]+$/g, "")
    .trim();
}

function updateLeadWaMeta(
  lead: CRMLead,
  patch: { status?: WaStatus; followUpDate?: string; plainNotes?: string }
): CRMLead {
  const status = patch.status ?? getWaStatus(lead);
  const followUp = patch.followUpDate ?? getFollowUpDate(lead);
  const body = patch.plainNotes !== undefined ? patch.plainNotes : stripWaMarkers(lead.notes);
  const parts = [body, `[WA_STATUS:${status}]`];
  if (followUp) parts.push(`[FOLLOW_UP:${followUp}]`);
  const now = new Date().toISOString();
  const isSent = status === "sent" || status === "replied" || status === "follow_up" || status === "converted";
  return {
    ...lead,
    notes: parts.filter(Boolean).join(" · "),
    msg_sent: isSent,
    msg_sent_at: isSent ? lead.msg_sent_at || now : lead.msg_sent_at,
    replied: status === "replied" || status === "converted",
    delivered: status === "converted",
    last_updated: now,
    _channel: "whatsapp",
  };
}

function extractInstagramHandle(url?: string): string | null {
  if (!url) return null;
  if (!url.toLowerCase().includes("instagram.com")) return null;
  return url;
}

function formatShortTime(iso?: string): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Never";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export default function WhatsAppOutreachClient({
  initialUser,
}: {
  initialUser: { id: string; email?: string; fullName?: string };
}) {
  const [tab, setTab] = useState<"queue" | "templates">("queue");
  const [showScrapePanel, setShowScrapePanel] = useState(false);

  // Isolated WhatsApp leads
  const [leads, setLeads] = useState<CRMLead[]>(() =>
    readStorageJson<CRMLead[]>(STORAGE_KEYS.leads, []).filter(isWhatsAppLead)
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Simple Templates
  const [templates, setTemplates] = useState<SimpleWhatsAppTemplate[]>(() =>
    typeof window !== "undefined" ? loadWhatsAppTemplates() : DEFAULT_WA_TEMPLATES
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(() =>
    getDefaultWhatsAppTemplate(
      typeof window !== "undefined" ? loadWhatsAppTemplates() : DEFAULT_WA_TEMPLATES
    ).id
  );
  const [draftName, setDraftName] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | WaStatus>("all");
  const [websiteFilter, setWebsiteFilter] = useState<ScrapeWebsiteFilter>("allPlaces");
  const [minStars, setMinStars] = useState<ScrapeMinStars>("any");
  const [minReviews, setMinReviews] = useState<number>(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Scrape form state
  const [queryText, setQueryText] = useState("");
  const [cityInput, setCityInput] = useState("");
  const [maxLeadsDraft, setMaxLeadsDraft] = useState("25");
  const [forceFresh, setForceFresh] = useState(false);
  const [isScraping, setIsScraping] = useState(false);
  const [scrapePhase, setScrapePhase] = useState<string | null>(null);
  const [conflictJobId, setConflictJobId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeRunRef = useRef<{ jobId?: string; runId?: string; activeKeyIndex?: number } | null>(null);

  // Open scrape panel when arriving from /whatsapp?scrape=1
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search.includes("scrape=1")) {
      Promise.resolve().then(() => setShowScrapePanel(true));
    }
  }, []);

  // Persist WhatsApp leads locally
  useEffect(() => {
    writeStorageJson(STORAGE_KEYS.leads, leads);
  }, [leads]);

  // Background Supabase sync (strictly WhatsApp leads only)
  const syncFromSupabase = useCallback(async (force = false) => {
    if (!isSupabaseConfigured) return;
    try {
      const rows = await fetchLeadsFromSupabase(force ? { force: true } : undefined);
      if (!rows) return;
      const waOnly = filterLeadsByChannel(rows, "whatsapp");
      setLeads(waOnly);
      writeStorageJson(STORAGE_KEYS.leads, waOnly);
      if (force) setNotice(`Synced ${waOnly.length} WhatsApp leads.`);
    } catch {
      if (force) setError("Could not reach Supabase right now.");
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void syncFromSupabase(false);
    });
    return () => {
      active = false;
    };
  }, [syncFromSupabase]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? getDefaultWhatsAppTemplate(templates),
    [templates, selectedTemplateId]
  );

  const visibleLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = leads
      .map((crm) => ({
        crm,
        scraped: crmToScrapedLead(crm),
        status: getWaStatus(crm),
        followUp: getFollowUpDate(crm),
      }))
      .filter(({ crm, scraped, status }) => {
        if (statusFilter !== "all" && status !== statusFilter) return false;
        if (websiteFilter === "withoutWebsite" && hasRealWebsite(scraped.website)) return false;
        if (websiteFilter === "withWebsite" && !hasRealWebsite(scraped.website)) return false;
        if (minStars !== "any") {
          const threshold = MIN_STARS_NUMERIC[minStars];
          if (typeof scraped.rating !== "number" || scraped.rating < threshold) return false;
        }
        if (minReviews > 0) {
          if (typeof scraped.reviewsCount !== "number" || scraped.reviewsCount < minReviews) return false;
        }
        if (!q) return true;
        return (
          crm.business_name.toLowerCase().includes(q) ||
          crm.city.toLowerCase().includes(q) ||
          crm.niche.toLowerCase().includes(q) ||
          scraped.phone.toLowerCase().includes(q)
        );
      });

    // Keep strictly unsent leads on top; move opened/sent/handled leads below automatically
    const isPending = (r: { crm: CRMLead; status: WaStatus }) =>
      !r.crm.msg_sent && (r.status === "new" || r.status === "ready");
    const pending = filtered.filter(isPending);
    const done = filtered
      .filter((r) => !isPending(r))
      .sort((a, b) => {
        const ta = a.crm.msg_sent_at || a.crm.last_updated || "";
        const tb = b.crm.msg_sent_at || b.crm.last_updated || "";
        return ta.localeCompare(tb);
      });
    return [...pending, ...done].map((r, i) => ({ ...r, serial: i + 1 }));
  }, [leads, search, statusFilter, websiteFilter, minStars, minReviews]);

  function getRenderedMessage(crm: CRMLead, scraped: ScrapedLead): string {
    return renderWhatsAppTemplate(activeTemplate.body, {
      name: crm.business_name,
      business_name: crm.business_name,
      category: crm.niche,
      city: crm.city,
      phone: scraped.phone,
      website: scraped.website || "",
    });
  }

  async function persistLeadUpdate(updated: CRMLead, moveToEnd = false) {
    setLeads((prev) => {
      const next = moveToEnd
        ? [...prev.filter((l) => l.id !== updated.id), updated]
        : prev.map((l) => (l.id === updated.id ? updated : l));
      // Flush synchronously so iOS Safari switching to WhatsApp Business never drops the update
      writeStorageJson(STORAGE_KEYS.leads, next);
      return next;
    });
    if (isSupabaseConfigured) {
      await upsertSingleLeadToSupabase(updated).catch(() => {});
    }
  }

  function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    const name = draftName.trim();
    const body = draftBody.trim();
    if (!name || !body) {
      setError("Enter both a template name and message.");
      return;
    }
    const now = new Date().toISOString();
    let next: SimpleWhatsAppTemplate[];
    if (editingTemplateId) {
      next = templates.map((t) =>
        t.id === editingTemplateId ? { ...t, name, body, updatedAt: now } : t
      );
      setSelectedTemplateId(editingTemplateId);
    } else {
      const created: SimpleWhatsAppTemplate = {
        id: `tpl-${Date.now()}`,
        name,
        body,
        isDefault: templates.length === 0,
        updatedAt: now,
      };
      next = [...templates, created];
      setSelectedTemplateId(created.id);
    }
    setTemplates(next);
    saveWhatsAppTemplates(next);
    setDraftName("");
    setDraftBody("");
    setEditingTemplateId(null);
    setError(null);
    setNotice("Template saved.");
  }

  function handleSetDefaultTemplate(id: string) {
    const next = templates.map((t) => ({ ...t, isDefault: t.id === id }));
    setTemplates(next);
    setSelectedTemplateId(id);
    saveWhatsAppTemplates(next);
    setNotice("Default template updated.");
  }

  function handleDeleteTemplate(id: string) {
    if (templates.length <= 1) {
      setError("Keep at least one WhatsApp template.");
      return;
    }
    const remaining = templates.filter((t) => t.id !== id);
    const hasDef = remaining.some((t) => t.isDefault);
    const next = hasDef
      ? remaining
      : remaining.map((t, i) => ({ ...t, isDefault: i === 0 }));
    setTemplates(next);
    if (selectedTemplateId === id) {
      setSelectedTemplateId(getDefaultWhatsAppTemplate(next).id);
    }
    saveWhatsAppTemplates(next);
    setNotice("Template deleted.");
  }

  async function handleRunScrape(e: React.FormEvent) {
    e.preventDefault();
    const rawQuery = queryText.trim();
    const rawCity = cityInput.trim();
    const combinedQuery =
      rawQuery && rawCity && !rawQuery.toLowerCase().includes(rawCity.toLowerCase())
        ? `${rawQuery} in ${rawCity}`
        : rawQuery || rawCity;

    if (!combinedQuery) {
      setError("Enter a shop category or city to scrape.");
      return;
    }
    const parsedMax = parseInt(maxLeadsDraft, 10);
    const resolvedMax = Number.isFinite(parsedMax) ? Math.min(Math.max(parsedMax, 1), 500) : 25;
    setMaxLeadsDraft(String(resolvedMax));

    const controller = new AbortController();
    abortRef.current = controller;
    setIsScraping(true);
    setError(null);
    setNotice(null);
    setConflictJobId(null);
    setScrapePhase("Starting Apify actor...");

    const customKeys = readStorageJson<string[]>(STORAGE_KEYS.apifyKeys, []);
    const collected: ScrapedLead[] = [];
    let totalFiltered = 0;
    let totalBilled = 0;
    let hasUsage = false;

    try {
      setScrapePhase("Starting Apify actor...");

      let startRes: Response | null = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          startRes = await fetch("/api/scrape", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              action: "start",
              searchQuery: combinedQuery,
              maxResults: resolvedMax,
              customApiTokens: customKeys.length > 0 ? customKeys : undefined,
              forceFresh,
              websiteFilter,
              minStars,
              minReviews: minReviews > 0 ? minReviews : undefined,
            }),
          });
          break;
        } catch (netErr) {
          if (controller.signal.aborted || attempt === 1) throw netErr;
          setScrapePhase("Connection dropped — retrying...");
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (!startRes) throw new Error("Could not connect to scraper.");

      const startText = await startRes.text();
      let data = {} as ScrapeResponseBody & { done?: boolean };
      try {
        data = JSON.parse(startText) as typeof data;
      } catch {
        throw new Error(`Invalid server response (${startRes.status})`);
      }
      if (!startRes.ok) {
        if (startRes.status === 409 && data.jobId) setConflictJobId(data.jobId);
        throw new Error(data.error || `Scrape failed (${startRes.status})`);
      }

      activeRunRef.current = {
        jobId: data.jobId,
        runId: data.runId,
        activeKeyIndex: data.activeKeyIndex,
      };
      if (typeof data.filteredOut === "number") totalFiltered += data.filteredOut;
      if (data.leads?.length) collected.push(...data.leads);

      let pollCount = 0;
      let netRetries = 0;
      let offset = data.nextOffset ?? 0;
      while (!data.done) {
        if (controller.signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (pollCount >= 220) throw new Error("Scrape timed out.");
        setScrapePhase(
          `Collecting leads (${Math.max(1, Math.round(pollCount * 1.5))}s)${
            collected.length > 0 ? ` · ${collected.length} found` : ""
          }`
        );
        pollCount += 1;
        await new Promise((r) => setTimeout(r, 1500));

        let pollRes: Response;
        try {
          pollRes = await fetch("/api/scrape", {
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
              maxResults: resolvedMax,
              customApiTokens: customKeys.length > 0 ? customKeys : undefined,
              websiteFilter,
              minStars,
              minReviews: minReviews > 0 ? minReviews : undefined,
            }),
          });
          netRetries = 0;
        } catch (pollErr) {
          if (controller.signal.aborted) throw pollErr;
          netRetries += 1;
          if (netRetries > 5) {
            throw new Error(
              collected.length > 0
                ? `Network dropped after collecting ${collected.length} leads.`
                : "Network connection failed. Check your internet and try again."
            );
          }
          setScrapePhase(`Reconnecting (${netRetries}/5)...`);
          continue;
        }

        const pollText = await pollRes.text();
        let pollData = {} as ScrapeResponseBody & { done?: boolean };
        try {
          pollData = JSON.parse(pollText) as typeof pollData;
        } catch {
          netRetries += 1;
          if (netRetries > 5) throw new Error(`Invalid polling response (${pollRes.status})`);
          continue;
        }
        if (!pollRes.ok && pollData.done) {
          throw new Error(pollData.error || `Scrape failed (${pollRes.status})`);
        }
        if (typeof pollData.nextOffset === "number") offset = pollData.nextOffset;
        if (typeof pollData.filteredOut === "number") totalFiltered += pollData.filteredOut;
        if (pollData.leads?.length) collected.push(...pollData.leads);
        if (pollData.done) {
          data = pollData;
          if (typeof pollData.actualUsageUsd === "number") {
            totalBilled += pollData.actualUsageUsd;
            hasUsage = true;
          }
        }
      }

      const existingScraped = leads.map(crmToScrapedLead);
      const { added, skippedCount } = deduplicateScrapedLeads(
        collected.slice(0, resolvedMax),
        existingScraped,
        leads
      );

      if (added.length > 0) {
        const now = new Date().toISOString();
        const fresh: CRMLead[] = added.map((l) => {
          const item = updateLeadWaMeta(scrapedToCRM(l, combinedQuery), { status: "ready" });
          if (rawCity) item.city = rawCity;
          item.created_at = now;
          return item;
        });
        setLeads((prev) => [...fresh, ...prev]);
        if (isSupabaseConfigured) {
          await upsertLeadsToSupabase(fresh).catch(() => {});
        }
      }

      const filt = totalFiltered > 0 ? ` · Filtered out ${totalFiltered}` : "";
      const dup = skippedCount > 0 ? ` · ${skippedCount} dupes skipped` : "";
      const bill = hasUsage ? ` · $${totalBilled.toFixed(4)} billed` : "";
      setNotice(`Added ${added.length} WhatsApp leads${filt}${dup}${bill}`);
      setShowScrapePanel(false);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setNotice("Scrape cancelled.");
      } else {
        setError(err instanceof Error ? err.message : "Failed to scrape leads.");
      }
    } finally {
      abortRef.current = null;
      activeRunRef.current = null;
      setScrapePhase(null);
      setIsScraping(false);
    }
  }

  async function handleCancelScrape() {
    abortRef.current?.abort();
    const meta = activeRunRef.current;
    const customKeys = readStorageJson<string[]>(STORAGE_KEYS.apifyKeys, []);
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
    }).catch(() => {});
  }

  async function handleDeleteLead(id: string) {
    setLeads((prev) => prev.filter((l) => l.id !== id));
    if (isSupabaseConfigured) {
      await deleteLeadsFromSupabase([id]).catch(() => {});
    }
  }

  async function handleResetWhatsAppLeads() {
    if (leads.length === 0) return;
    if (
      !window.confirm(
        `Delete all ${leads.length} WhatsApp Outreach leads? Your Cold Calling leads will NOT be touched.`
      )
    ) {
      return;
    }
    const ids = leads.map((l) => l.id);
    setLeads([]);
    writeStorageJson(STORAGE_KEYS.leads, []);
    if (isSupabaseConfigured) {
      await deleteLeadsFromSupabase(ids).catch(() => {});
    }
    setNotice("Cleared all WhatsApp Outreach leads. Cold Calling leads are untouched.");
  }

  const previewSample = visibleLeads[0];
  const previewText = renderWhatsAppTemplate(draftBody || activeTemplate.body, {
    name: previewSample?.crm.business_name || "Brew Corner",
    business_name: previewSample?.crm.business_name || "Brew Corner",
    category: previewSample?.crm.niche || "Cafe",
    city: previewSample?.crm.city || "Jaipur",
    phone: previewSample?.scraped.phone || "+91 98765 43210",
    website: previewSample?.scraped.website || "",
  });

  return (
    <AppShell userEmail={initialUser.email}>
      <div className="space-y-6">
        {/* Page Header */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.025em] text-[#1D1D1F] sm:text-[38px]">
                WhatsApp Outreach
              </h1>
              <span className="rounded-full bg-[#E9F7EF] px-3 py-1 text-[11px] font-semibold text-[#03A10E]">
                WhatsApp
              </span>
            </div>
            <p className="mt-1 text-[15px] text-[#6E6E73]">
              {leads.length} WhatsApp leads · Isolated from Cold Calling.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {visibleLeads.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  void downloadVcf(
                    visibleLeads.map((v) => v.scraped),
                    "WhatsAppLeads",
                    "apple"
                  )
                }
                className="apple-pill inline-flex h-10 cursor-pointer items-center gap-1.5 bg-[#E8E8ED] px-4 text-[13px] font-medium text-[#1D1D1F] hover:bg-[#D2D2D7]"
              >
                <Download className="h-4 w-4" />
                Export .vcf
              </button>
            )}
            {leads.length > 0 && (
              <button
                type="button"
                onClick={() => void handleResetWhatsAppLeads()}
                className="apple-pill inline-flex h-10 cursor-pointer items-center gap-1.5 bg-[#FFF2F2] px-4 text-[13px] font-medium text-[#C50000] hover:bg-[#FFE3E3]"
              >
                <Trash2 className="h-4 w-4" />
                Reset List
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowScrapePanel((v) => !v)}
              className="apple-pill inline-flex h-10 cursor-pointer items-center gap-1.5 bg-[#0071E3] px-5 text-[14px] font-medium text-white hover:bg-[#0066CC]"
            >
              <Plus className="h-4 w-4" />
              Scrape Leads
            </button>
          </div>
        </header>

        {/* Notices */}
        {error && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#FFF2F2] px-4 py-3 text-[13px] font-medium text-[#C50000]">
            <span>{error}</span>
            <div className="flex items-center gap-2">
              {conflictJobId && (
                <button
                  type="button"
                  onClick={async () => {
                    await fetch(`/api/scrape?jobId=${encodeURIComponent(conflictJobId)}`, {
                      method: "DELETE",
                    }).catch(() => {});
                    setConflictJobId(null);
                    setError(null);
                  }}
                  className="apple-pill cursor-pointer bg-[#C50000] px-3 py-1 text-[12px] font-medium text-white"
                >
                  Clear Lock
                </button>
              )}
              <button
                type="button"
                onClick={() => setError(null)}
                className="cursor-pointer text-[#6E6E73]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        {notice && (
          <div className="flex items-center justify-between rounded-2xl bg-[#E9F7EF] px-4 py-3 text-[13px] font-medium text-[#0A6E14]">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Collapsible Scrape Panel */}
        {showScrapePanel && (
          <form onSubmit={handleRunScrape} className="apple-card space-y-5 p-5 sm:p-7">
            <div className="flex items-center justify-between">
              <h2 className="text-[20px] font-semibold text-[#1D1D1F]">Scrape WhatsApp Leads</h2>
              <button
                type="button"
                onClick={() => setShowScrapePanel(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#F5F5F7] text-[#6E6E73]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-12">
              <div className="space-y-1 sm:col-span-5">
                <label htmlFor="wa-query" className="text-[12px] font-medium text-[#6E6E73]">
                  Shop / Category
                </label>
                <input
                  id="wa-query"
                  type="text"
                  value={queryText}
                  onChange={(e) => setQueryText(e.target.value)}
                  placeholder="e.g. clothing stores, cafes"
                  className="w-full rounded-2xl border border-[#D2D2D7] bg-[#F5F5F7] px-4 py-2.5 text-base text-[#1D1D1F] outline-none focus:border-[#0071E3] focus:bg-white sm:text-[14px]"
                />
              </div>
              <div className="space-y-1 sm:col-span-4">
                <label htmlFor="wa-city" className="text-[12px] font-medium text-[#6E6E73]">
                  City / Location
                </label>
                <input
                  id="wa-city"
                  type="text"
                  value={cityInput}
                  onChange={(e) => setCityInput(e.target.value)}
                  placeholder="e.g. Jaipur"
                  className="w-full rounded-2xl border border-[#D2D2D7] bg-[#F5F5F7] px-4 py-2.5 text-base text-[#1D1D1F] outline-none focus:border-[#0071E3] focus:bg-white sm:text-[14px]"
                />
              </div>
              <div className="space-y-1 sm:col-span-3">
                <label htmlFor="wa-max" className="text-[12px] font-medium text-[#6E6E73]">
                  Max Leads (1–500)
                </label>
                <input
                  id="wa-max"
                  type="text"
                  inputMode="numeric"
                  value={maxLeadsDraft}
                  onChange={(e) => setMaxLeadsDraft(e.target.value.replace(/[^0-9]/g, ""))}
                  className="w-full rounded-2xl border border-[#D2D2D7] bg-[#F5F5F7] px-4 py-2.5 text-base font-medium text-[#1D1D1F] outline-none focus:border-[#0071E3] focus:bg-white sm:text-[14px]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#6E6E73]">
                <span>Est. ~${estimateScrapeCostUsd(Number(maxLeadsDraft) || 25).toFixed(2)}</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={forceFresh}
                    onChange={(e) => setForceFresh(e.target.checked)}
                    className="accent-[#0071E3]"
                  />
                  Fresh crawl
                </label>
              </div>
              <div className="flex items-center gap-2">
                {isScraping && (
                  <button
                    type="button"
                    onClick={() => void handleCancelScrape()}
                    className="apple-pill cursor-pointer bg-[#FFF2F2] px-4 py-2 text-[13px] font-medium text-[#C50000]"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isScraping || (!queryText.trim() && !cityInput.trim())}
                  className="apple-pill cursor-pointer bg-[#0071E3] px-5 py-2.5 text-[14px] font-medium text-white hover:bg-[#0066CC] disabled:opacity-45"
                >
                  {isScraping ? scrapePhase || "Scraping..." : "Run Scrape"}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Simple Tab Switcher: Queue | Templates */}
        <div className="inline-flex rounded-full bg-[#E8E8ED] p-1">
          {(
            [
              { id: "queue", label: `Queue (${visibleLeads.length})` },
              { id: "templates", label: `Templates (${templates.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`apple-pill cursor-pointer px-5 py-1.5 text-[13px] font-medium ${
                tab === t.id ? "bg-white text-[#1D1D1F] shadow-sm" : "text-[#6E6E73]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* QUEUE TAB */}
        {tab === "queue" && (
          <div className="space-y-4">
            {/* Compact Filters */}
            <div className="apple-card space-y-3.5 p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6E73]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search business, city, or phone..."
                    className="w-full rounded-full bg-[#F5F5F7] py-2 pl-10 pr-4 text-base text-[#1D1D1F] outline-none focus:ring-2 focus:ring-[#0071E3]/30 sm:text-[14px]"
                  />
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-full bg-[#F5F5F7] p-1 sm:w-auto">
                  {(
                    [
                      { id: "allPlaces", label: "All" },
                      { id: "withoutWebsite", label: "No Site" },
                      { id: "withWebsite", label: "Has Site" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setWebsiteFilter(opt.id)}
                      className={`apple-pill cursor-pointer px-3 py-1.5 text-[12px] font-medium ${
                        websiteFilter === opt.id
                          ? "bg-[#1D1D1F] text-white"
                          : "text-[#6E6E73] hover:text-[#1D1D1F]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <select
                  value={minStars}
                  onChange={(e) => setMinStars(e.target.value as ScrapeMinStars)}
                  aria-label="Minimum rating"
                  className="rounded-full bg-[#F5F5F7] px-3.5 py-2 text-base font-medium text-[#1D1D1F] outline-none sm:text-[13px]"
                >
                  <option value="any">Any ★</option>
                  <option value="three">3.0★+</option>
                  <option value="threeAndHalf">3.5★+</option>
                  <option value="four">4.0★+</option>
                  <option value="fourAndHalf">4.5★+</option>
                </select>
                <select
                  value={minReviews}
                  onChange={(e) => setMinReviews(Number(e.target.value) || 0)}
                  aria-label="Minimum reviews"
                  className="rounded-full bg-[#F5F5F7] px-3.5 py-2 text-base font-medium text-[#1D1D1F] outline-none sm:text-[13px]"
                >
                  <option value={0}>Any reviews</option>
                  <option value={10}>10+ reviews</option>
                  <option value={20}>20+ reviews</option>
                  <option value={50}>50+ reviews</option>
                  <option value={100}>100+ reviews</option>
                </select>
              </div>

              <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => setStatusFilter("all")}
                  className={`apple-pill shrink-0 cursor-pointer px-3 py-1 text-[12px] font-medium ${
                    statusFilter === "all"
                      ? "bg-[#1D1D1F] text-white"
                      : "bg-[#F5F5F7] text-[#424245]"
                  }`}
                >
                  All
                </button>
                {(Object.keys(WA_STATUS_LABELS) as WaStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`apple-pill shrink-0 cursor-pointer px-3 py-1 text-[12px] font-medium ${
                      statusFilter === st
                        ? "bg-[#1D1D1F] text-white"
                        : "bg-[#F5F5F7] text-[#424245]"
                    }`}
                  >
                    {WA_STATUS_LABELS[st]}
                  </button>
                ))}
              </div>
            </div>

            {visibleLeads.length === 0 ? (
              <div className="apple-card px-6 py-12 text-center">
                <p className="text-[19px] font-semibold text-[#1D1D1F]">No WhatsApp leads yet</p>
                <p className="mt-1.5 text-[14px] text-[#6E6E73]">
                  Start scraping to build your outreach list.
                </p>
                <button
                  type="button"
                  onClick={() => setShowScrapePanel(true)}
                  className="apple-pill mt-5 inline-flex cursor-pointer items-center gap-1.5 bg-[#0071E3] px-5 py-2.5 text-[14px] font-medium text-white"
                >
                  <Plus className="h-4 w-4" /> Scrape Leads
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {visibleLeads.map(({ crm, scraped, status, followUp, serial }) => {
                  const message = getRenderedMessage(crm, scraped);
                  const waHref = buildWhatsAppUniversalUrl(scraped.whatsappPhone || scraped.phone, message);
                  const rev = formatReviewCount(scraped.reviewsCount);
                  const igUrl = extractInstagramHandle(scraped.website);
                  const realSite = hasRealWebsite(scraped.website) ? scraped.website : null;

                  return (
                    <article key={crm.id} className="apple-card p-5 sm:p-6">
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[12px] font-semibold text-[#6E6E73]">
                              #{String(serial).padStart(2, "0")}
                            </span>
                            <h3 className="text-[17px] font-semibold text-[#1D1D1F]">
                              {crm.business_name}
                            </h3>
                            <span className="rounded-full bg-[#F5F5F7] px-2.5 py-0.5 text-[11px] font-medium text-[#424245]">
                              {crm.niche}
                            </span>
                            {typeof scraped.rating === "number" && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FFF9F4] px-2.5 py-0.5 text-[11px] font-semibold text-[#B64400]">
                                <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                                {scraped.rating}
                                {rev ? ` (${rev})` : ""}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[#6E6E73]">
                            <span className="font-mono text-[#1D1D1F]">{scraped.phone}</span>
                            <span>{crm.city}</span>
                            <span>Last: {formatShortTime(crm.msg_sent_at || crm.last_updated)}</span>
                            {realSite && (
                              <a
                                href={realSite}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[#0066CC] hover:underline"
                              >
                                Website <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            {igUrl && (
                              <a
                                href={igUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[#0066CC] hover:underline"
                              >
                                Instagram <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <select
                              value={status}
                              onChange={(e) =>
                                void persistLeadUpdate(
                                  updateLeadWaMeta(crm, { status: e.target.value as WaStatus })
                                )
                              }
                              aria-label={`Status for ${crm.business_name}`}
                              className="rounded-full bg-[#F5F5F7] px-3 py-1.5 text-base font-medium text-[#1D1D1F] outline-none sm:text-[12px]"
                            >
                              {(Object.keys(WA_STATUS_LABELS) as WaStatus[]).map((st) => (
                                <option key={st} value={st}>
                                  {WA_STATUS_LABELS[st]}
                                </option>
                              ))}
                            </select>

                            <input
                              type="date"
                              value={followUp}
                              onChange={(e) =>
                                void persistLeadUpdate(
                                  updateLeadWaMeta(crm, { followUpDate: e.target.value })
                                )
                              }
                              aria-label={`Follow-up date for ${crm.business_name}`}
                              className="rounded-full bg-[#F5F5F7] px-3 py-1.5 text-base text-[#1D1D1F] outline-none sm:text-[12px]"
                            />

                            <input
                              type="text"
                              defaultValue={stripWaMarkers(crm.notes)}
                              onBlur={(e) =>
                                void persistLeadUpdate(
                                  updateLeadWaMeta(crm, { plainNotes: e.target.value })
                                )
                              }
                              placeholder="Add note..."
                              className="min-w-[160px] flex-1 rounded-full bg-[#F5F5F7] px-3.5 py-1.5 text-base text-[#1D1D1F] outline-none sm:text-[12px]"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => {
                              e.preventDefault();
                              void persistLeadUpdate(
                                updateLeadWaMeta(crm, { status: "sent" }),
                                true
                              );
                              openWhatsAppChat(
                                scraped.whatsappPhone || scraped.phone,
                                message,
                                "desktop",
                                "business"
                              );
                            }}
                            className={`apple-pill inline-flex min-h-[40px] items-center gap-1.5 px-4 text-[13px] font-medium text-white ${
                              status === "sent" || crm.msg_sent
                                ? "bg-[#6E6E73] hover:bg-[#424245]"
                                : "bg-[#03A10E] hover:bg-[#02870B]"
                            }`}
                          >
                            {status === "sent" || crm.msg_sent ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <MessageCircle className="h-4 w-4" />
                            )}
                            {status === "sent" || crm.msg_sent ? "Sent" : "WhatsApp"}
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(message);
                              setCopiedId(crm.id);
                              setTimeout(() => setCopiedId((p) => (p === crm.id ? null : p)), 1800);
                            }}
                            className="apple-pill inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 bg-[#F5F5F7] px-3.5 text-[13px] font-medium text-[#1D1D1F] hover:bg-[#E8E8ED]"
                          >
                            {copiedId === crm.id ? (
                              <Check className="h-4 w-4 text-[#03A10E]" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                            {copiedId === crm.id ? "Copied" : "Copy"}
                          </button>
                          <a
                            href={`tel:+${(scraped.whatsappPhone || scraped.phone).replace(/\D/g, "")}`}
                            className="apple-pill inline-flex min-h-[40px] items-center justify-center bg-[#F5F5F7] px-3 text-[#1D1D1F] hover:bg-[#E8E8ED]"
                            aria-label={`Call ${crm.business_name}`}
                          >
                            <PhoneCall className="h-4 w-4" />
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleDeleteLead(crm.id)}
                            className="apple-pill inline-flex min-h-[40px] cursor-pointer items-center justify-center bg-[#F5F5F7] px-3 text-[#6E6E73] hover:bg-[#FFF2F2] hover:text-[#C50000]"
                            aria-label={`Delete ${crm.business_name}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SIMPLE TEMPLATES TAB */}
        {tab === "templates" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Simple Editor */}
            <form onSubmit={handleSaveTemplate} className="apple-card space-y-4 p-6 lg:col-span-7">
              <div className="flex items-center justify-between">
                <h2 className="text-[20px] font-semibold text-[#1D1D1F]">
                  {editingTemplateId ? "Edit Template" : "New WhatsApp Template"}
                </h2>
                {editingTemplateId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTemplateId(null);
                      setDraftName("");
                      setDraftBody("");
                    }}
                    className="cursor-pointer text-[13px] font-medium text-[#0066CC]"
                  >
                    Cancel edit
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="tpl-name" className="text-[12px] font-medium text-[#6E6E73]">
                  Template name
                </label>
                <input
                  id="tpl-name"
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="e.g. All-in-One QR Intro"
                  className="w-full rounded-2xl border border-[#D2D2D7] bg-[#F5F5F7] px-4 py-2.5 text-base text-[#1D1D1F] outline-none focus:border-[#0071E3] focus:bg-white sm:text-[14px]"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-[12px] font-medium text-[#6E6E73]">
                  Insert variable
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {WA_TEMPLATE_VARIABLES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        const el = bodyTextareaRef.current;
                        if (el && typeof el.selectionStart === "number") {
                          const start = el.selectionStart;
                          const end = el.selectionEnd ?? start;
                          setDraftBody((prev) => `${prev.slice(0, start)}${v}${prev.slice(end)}`);
                          requestAnimationFrame(() => {
                            el.focus();
                            const nextPos = start + v.length;
                            el.setSelectionRange(nextPos, nextPos);
                          });
                        } else {
                          setDraftBody((prev) => `${prev}${prev && !prev.endsWith(" ") ? " " : ""}${v}`);
                        }
                      }}
                      className="apple-pill cursor-pointer bg-[#F5F5F7] px-3 py-1 font-mono text-[12px] font-medium text-[#0066CC] hover:bg-[#E8F2FC]"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="tpl-body" className="text-[12px] font-medium text-[#6E6E73]">
                  Message
                </label>
                <textarea
                  ref={bodyTextareaRef}
                  id="tpl-body"
                  rows={5}
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  placeholder="Hi {{business_name}}, we build All-in-One QR stands in {{city}}..."
                  className="w-full rounded-2xl border border-[#D2D2D7] bg-[#F5F5F7] px-4 py-3 text-base text-[#1D1D1F] outline-none focus:border-[#0071E3] focus:bg-white sm:text-[14px]"
                />
              </div>

              <div className="rounded-2xl bg-[#F5F5F7] p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6E73]">
                  Live preview
                </p>
                <p className="mt-1.5 whitespace-pre-wrap text-[14px] leading-relaxed text-[#1D1D1F]">
                  {previewText}
                </p>
              </div>

              <button
                type="submit"
                className="apple-pill cursor-pointer bg-[#0071E3] px-6 py-2.5 text-[14px] font-medium text-white hover:bg-[#0066CC]"
              >
                Save template
              </button>
            </form>

            {/* Saved Templates List */}
            <div className="apple-card space-y-3 p-6 lg:col-span-5">
              <h2 className="text-[20px] font-semibold text-[#1D1D1F]">Saved Templates</h2>
              <div className="space-y-2.5">
                {templates.map((tpl) => {
                  const isActive = activeTemplate.id === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      className={`rounded-2xl border p-4 ${
                        isActive
                          ? "border-[#0071E3] bg-[#F5F9FF]"
                          : "border-[#D2D2D7]/60 bg-[#F5F5F7]/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-[15px] font-semibold text-[#1D1D1F]">{tpl.name}</p>
                          {tpl.isDefault && (
                            <span className="mt-0.5 inline-block rounded-full bg-[#E9F7EF] px-2 py-0.5 text-[10px] font-semibold text-[#03A10E]">
                              Default
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteTemplate(tpl.id)}
                          aria-label={`Delete ${tpl.name}`}
                          className="cursor-pointer text-[#6E6E73] hover:text-[#C50000]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <p className="mt-2 line-clamp-2 text-[13px] text-[#6E6E73]">{tpl.body}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTemplateId(tpl.id);
                            setTab("queue");
                            setNotice(`Using template "${tpl.name}".`);
                          }}
                          className="apple-pill cursor-pointer bg-[#1D1D1F] px-3 py-1 text-[12px] font-medium text-white"
                        >
                          Use template
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTemplateId(tpl.id);
                            setDraftName(tpl.name);
                            setDraftBody(tpl.body);
                          }}
                          className="apple-pill cursor-pointer bg-white px-3 py-1 text-[12px] font-medium text-[#1D1D1F]"
                        >
                          Edit
                        </button>
                        {!tpl.isDefault && (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultTemplate(tpl.id)}
                            className="apple-pill cursor-pointer bg-white px-3 py-1 text-[12px] font-medium text-[#0066CC]"
                          >
                            Set as default
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
