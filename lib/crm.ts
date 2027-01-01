import type { CallOutcome, CRMLead, CRMStatusFilter, LeadChannel } from "./crm-types";
import type { ScrapedLead } from "./types";
import { classifyNiche, getNicheMeta, type NicheCategory } from "./offers";
import { extractLocationFromQuery } from "./vcf";

export const CALL_CHANNEL_MARKER = "[CHANNEL:call]";
const CALL_OUTCOME_REGEX = /\[OUTCOME:(no_answer|busy|callback|interested|not_interested)\]/i;

export function isCallLead(lead: Pick<CRMLead, "notes" | "_channel">): boolean {
  if (lead._channel === "call") return true;
  if (lead._channel === "whatsapp") return false;
  return typeof lead.notes === "string" && lead.notes.includes(CALL_CHANNEL_MARKER);
}

export function isWhatsAppLead(lead: Pick<CRMLead, "notes" | "_channel">): boolean {
  return !isCallLead(lead);
}

export function filterLeadsByChannel(leads: CRMLead[], channel: LeadChannel): CRMLead[] {
  return channel === "call" ? leads.filter(isCallLead) : leads.filter(isWhatsAppLead);
}

export function getCallOutcome(lead: Pick<CRMLead, "notes" | "_callOutcome">): CallOutcome {
  if (lead._callOutcome && lead._callOutcome !== "none") return lead._callOutcome;
  const match = (lead.notes || "").match(CALL_OUTCOME_REGEX);
  if (match?.[1]) return match[1].toLowerCase() as CallOutcome;
  return "none";
}

export function stripInternalLeadMarkers(notes?: string | null): string {
  if (!notes) return "";
  return notes
    .replaceAll(CALL_CHANNEL_MARKER, "")
    .replace(CALL_OUTCOME_REGEX, "")
    .replace(/\s*·\s*·\s*/g, " · ")
    .replace(/^[\s·]+|[\s·]+$/g, "")
    .trim();
}

export function markLeadAsCall(lead: CRMLead): CRMLead {
  const baseNotes = lead.notes || "";
  const notes = baseNotes.includes(CALL_CHANNEL_MARKER)
    ? baseNotes
    : [baseNotes.trim(), CALL_CHANNEL_MARKER].filter(Boolean).join(" · ");
  return {
    ...lead,
    notes,
    _channel: "call",
  };
}

export function applyCallOutcomeToLead(
  lead: CRMLead,
  outcome: CallOutcome,
  called: boolean
): CRMLead {
  const cleaned = stripInternalLeadMarkers(lead.notes);
  const parts = [cleaned, CALL_CHANNEL_MARKER];
  if (outcome !== "none") {
    parts.push(`[OUTCOME:${outcome}]`);
  }
  const now = new Date().toISOString();
  return {
    ...lead,
    notes: parts.filter(Boolean).join(" · "),
    msg_sent: called,
    msg_sent_at: called ? lead.msg_sent_at || now : "",
    replied: outcome === "interested" || outcome === "callback",
    last_updated: now,
    _channel: "call",
    _called: called,
    _calledAt: called ? lead._calledAt || now : "",
    _callOutcome: outcome,
  };
}

/** Format a review count compactly for badges (e.g. 128 -> "128", 1240 -> "1.2k"), returning null for 0/empty/NaN */
export function formatReviewCount(count?: number | null): string | null {
  if (typeof count !== "number" || !Number.isFinite(count)) return null;
  const intVal = Math.trunc(count);
  if (intVal <= 0) return null;
  if (intVal >= 1000) {
    const compact =
      intVal >= 10_000
        ? Math.round(intVal / 1000).toString()
        : (intVal / 1000).toFixed(1).replace(/\.0$/, "");
    return `${compact}k`;
  }
  return String(intVal);
}

/** Fallback parser for older cached/Supabase records that stored review count inside notes */
export function parseReviewCountFromNotes(notes?: string | null): number | undefined {
  if (!notes) return undefined;
  const match = notes.match(/★\s*[\d.]+\s*\(([\d,]+)\s*reviews?\)/i);
  if (!match) return undefined;
  const parsed = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
  return Math.trunc(parsed);
}

/** Build comprehensive notes string with address, rating, website */
export function buildLeadNotes(lead: ScrapedLead): string {
  const parts: string[] = [];
  if (lead.address) parts.push(`Address: ${lead.address}`);
  if (typeof lead.rating === "number" && Number.isFinite(lead.rating)) {
    const rev =
      typeof lead.reviewsCount === "number" && Number.isFinite(lead.reviewsCount) && lead.reviewsCount > 0
        ? ` (${Math.trunc(lead.reviewsCount)} reviews)`
        : "";
    parts.push(`★ ${lead.rating}${rev}`);
  }
  if (lead.website) parts.push(`Web: ${lead.website}`);
  if (lead.googleMapsUrl) parts.push(`Maps: ${lead.googleMapsUrl}`);
  return parts.join(" · ") || lead.address || "";
}

/** Convert a ScrapedLead from the scraper into a CRMLead with full details */
export function scrapedToCRM(
  lead: ScrapedLead,
  searchQuery: string
): CRMLead {
  const city = extractLocationFromQuery(searchQuery);
  const nicheCategory = classifyNiche(lead.category, lead.title, searchQuery);
  const niche = getNicheMeta(nicheCategory).label;
  const now = new Date().toISOString();

  return {
    id: lead.id,
    business_name: lead.title,
    city: city || searchQuery,
    niche,
    contact: lead.whatsappPhone || lead.phone,
    msg_sent: false,
    replied: false,
    demo_sent: false,
    details_received: false,
    in_progress: false,
    delivered: false,
    quote_amount: 0,
    notes: buildLeadNotes(lead),
    msg_sent_at: "",
    last_updated: now,
    _whatsappPhone: lead.whatsappPhone,
    _googleMapsUrl: lead.googleMapsUrl,
    _category: lead.category,
    _rating: lead.rating,
    _reviewsCount: lead.reviewsCount,
    _website: lead.website,
    _address: lead.address,
  };
}

/** Fallback parser for older cached/Supabase records that stored rating inside notes */
function parseRatingFromNotes(notes?: string | null): number | undefined {
  if (!notes) return undefined;
  const match = notes.match(/★\s*([\d.]+)/);
  if (!match) return undefined;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/** Fallback parser for older cached/Supabase records that stored website inside notes */
function parseWebsiteFromNotes(notes?: string | null): string | undefined {
  if (!notes) return undefined;
  const match = notes.match(/Web:\s*(\S+)/i);
  if (!match) return undefined;
  return match[1].replace(/[·,]+$/, "").trim() || undefined;
}

/** Convert a stored Supabase CRMLead back to ScrapedLead for shared drawers & outreach helpers */
export function crmToScrapedLead(crm: CRMLead): ScrapedLead {
  const digits = (crm._whatsappPhone || crm.contact || "").replace(/\D/g, "");
  const rawRating =
    typeof crm._rating === "number" && Number.isFinite(crm._rating)
      ? crm._rating
      : parseRatingFromNotes(crm.notes);
  const rawWebsite = crm._website?.trim() || parseWebsiteFromNotes(crm.notes);
  const rawReviews =
    typeof crm._reviewsCount === "number" && Number.isFinite(crm._reviewsCount)
      ? Math.trunc(crm._reviewsCount)
      : parseReviewCountFromNotes(crm.notes);
  return {
    id: crm.id,
    title: crm.business_name,
    phone: crm.contact || crm._whatsappPhone || "",
    whatsappPhone: digits || crm.contact || "",
    address: crm._address,
    category: crm._category || crm.niche,
    rating: rawRating,
    reviewsCount: typeof rawReviews === "number" && rawReviews >= 0 ? rawReviews : undefined,
    website: rawWebsite,
    googleMapsUrl: crm._googleMapsUrl,
  };
}

export interface ScrapeBatchSummary {
  key: string;
  city: string;
  nicheLabel: string;
  nicheCategory: NicheCategory;
  timestamp: string;
  count: number;
  leadIds: string[];
}

/** Derive chronological Scrape History batches from Supabase CRM leads */
export function deriveScrapeBatches(leads: CRMLead[]): ScrapeBatchSummary[] {
  const buckets = new Map<string, ScrapeBatchSummary>();

  for (const l of leads) {
    const city = (l.city || "Local").trim();
    const nicheLabel = (l.niche || "Other Businesses").trim();
    const ts = l.created_at || l.last_updated || "";
    const batchTsKey = ts ? ts.slice(0, 16) : "unknown";
    const key = `${city.toLowerCase()}|${nicheLabel.toLowerCase()}|${batchTsKey}`;

    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.leadIds.push(l.id);
      if (ts && (!existing.timestamp || ts > existing.timestamp)) {
        existing.timestamp = ts;
      }
    } else {
      buckets.set(key, {
        key,
        city,
        nicheLabel,
        nicheCategory: classifyNiche(l._category || nicheLabel, l.business_name, `${nicheLabel} ${city}`),
        timestamp: ts,
        count: 1,
        leadIds: [l.id],
      });
    }
  }

  return Array.from(buckets.values()).sort((a, b) =>
    (b.timestamp || "").localeCompare(a.timestamp || "")
  );
}

const LEAD_CACHE_STORAGE_KEYS = [
  "leadflow_saved_leads",
  "leadflow_crm_leads",
  "leadflow_saved_stats",
  "leadflow_opened_ids",
  "leadflow_called_ids",
  "leadflow_starred_ids",
  "leadflow_niche_overrides",
  "leadflow_template_overrides_v1",
] as const;

/** Clear cached lead, batch, and outreach state in localStorage without wiping agency settings */
export function clearCachedLeadState(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of LEAD_CACHE_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {}
}

let clientBooted = false;

export function isClientBooted(): boolean {
  return clientBooted;
}

export function markClientBooted(): void {
  clientBooted = true;
}

export function readCachedJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/** Convert a ScrapedLead into a full CRMLead ready for WhatsApp send and Supabase sync */
export function scrapedToCRMLead(
  lead: ScrapedLead,
  location: string,
  searchQuery?: string
): CRMLead {
  const now = new Date().toISOString();
  let niche = lead.category || "";
  if (!niche && searchQuery) {
    const parts = searchQuery.split(" in ");
    niche = parts.length >= 2 ? parts[0].trim() : searchQuery;
  }
  if (!niche) niche = "Local Business";

  return {
    id: lead.id,
    business_name: lead.title,
    city: location || "Local",
    niche,
    contact: lead.whatsappPhone || lead.phone,
    msg_sent: true,
    replied: false,
    demo_sent: false,
    details_received: false,
    in_progress: false,
    delivered: false,
    notes: buildLeadNotes(lead),
    msg_sent_at: now,
    last_updated: now,
  };
}

/** Count how many CRM checkbox stages are ticked */
export function countProgress(lead: CRMLead): number {
  return [
    lead.msg_sent,
    lead.replied,
    lead.demo_sent,
    lead.details_received,
    lead.in_progress,
    lead.delivered,
  ].filter(Boolean).length;
}

/** Days since a date string */
function daysSince(isoStr: string): number {
  if (!isoStr) return 999;
  const diff = Date.now() - new Date(isoStr).getTime();
  return diff / (1000 * 60 * 60 * 24);
}

/** Filter leads by CRM status tab */
export function filterByStatus(
  leads: CRMLead[],
  status: CRMStatusFilter
): CRMLead[] {
  switch (status) {
    case "all":
      return leads;
    case "ready":
      return leads.filter((l) => !l.msg_sent);
    case "follow_up":
      return leads.filter(
        (l) => l.msg_sent && !l.replied && daysSince(l.msg_sent_at) > 3
      );
    case "active_replies":
      return leads.filter((l) => l.replied && !l.delivered);
    case "in_production":
      return leads.filter(
        (l) => (l.details_received || l.in_progress) && !l.delivered
      );
    case "completed":
      return leads.filter((l) => l.delivered);
    default:
      return leads;
  }
}

/** Sort leads by last_updated descending */
export function sortByLastUpdated(leads: CRMLead[]): CRMLead[] {
  return [...leads].sort((a, b) => {
    const ta = a.last_updated ? new Date(a.last_updated).getTime() : 0;
    const tb = b.last_updated ? new Date(b.last_updated).getTime() : 0;
    return tb - ta;
  });
}

/** Export filtered leads to CSV and trigger download */
export function exportCSV(leads: CRMLead[], filename = "leadflow-export.csv") {
  const headers = [
    "id",
    "business_name",
    "city",
    "niche",
    "contact",
    "msg_sent",
    "replied",
    "demo_sent",
    "details_received",
    "in_progress",
    "delivered",
    "notes",
    "msg_sent_at",
    "last_updated",
  ];
  const rows = leads.map((l) =>
    headers
      .map((h) => {
        const val = (l as unknown as Record<string, unknown>)[h] ?? "";
        const str = String(val);
        return str.includes(",") || str.includes('"') || str.includes("\n")
          ? `"${str.replace(/"/g, '""')}"`
          : str;
      })
      .join(",")
  );
  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
