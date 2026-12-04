import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CRMLead } from "./crm-types";
import { exportCSV } from "./crm";
import {
  DEFAULT_OFFER_CONFIG,
  DEFAULT_QUOTE_SERVICES,
  normalizePhoneKey,
  parseQuoteAmountFromNotes,
  type OfferSettingsConfig,
  type QuoteServiceItem,
} from "./offers";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL &&
    SUPABASE_KEY &&
    !SUPABASE_KEY.includes("your_key") &&
    !SUPABASE_KEY.includes("placeholder")
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false },
    })
  : null;

export interface SupabaseLeadRow {
  id: string;
  business_name: string;
  city: string;
  niche: string;
  contact: string;
  msg_sent: boolean;
  replied: boolean;
  demo_sent: boolean;
  details_received: boolean;
  in_progress: boolean;
  delivered: boolean;
  quote_amount: number | string | null;
  notes: string;
  msg_sent_at: string | null;
  rating: number | string | null;
  reviews_count: number | null;
  website: string | null;
  address: string | null;
  google_maps_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseAgencySettingsRow {
  id: string;
  base_demo_url: string;
  upi_id: string;
  daily_limit: number;
  batch_size: number;
  pricing: QuoteServiceItem[] | null;
  templates: Partial<OfferSettingsConfig> | null;
}

export { normalizePhoneKey, exportCSV as exportLeadsCSV };

function rowToCRMLead(row: SupabaseLeadRow): CRMLead {
  const quoteNum =
    typeof row.quote_amount === "number"
      ? row.quote_amount
      : Number(row.quote_amount || 0);
  const ratingNum =
    row.rating !== null && row.rating !== undefined ? Number(row.rating) : undefined;

  return {
    id: row.id,
    business_name: row.business_name,
    city: row.city || "",
    niche: row.niche || "Other Businesses",
    contact: row.contact,
    msg_sent: Boolean(row.msg_sent),
    replied: Boolean(row.replied),
    demo_sent: Boolean(row.demo_sent),
    details_received: Boolean(row.details_received),
    in_progress: Boolean(row.in_progress),
    delivered: Boolean(row.delivered),
    quote_amount: Number.isFinite(quoteNum) ? quoteNum : 0,
    notes: row.notes || "",
    msg_sent_at: row.msg_sent_at || "",
    last_updated: row.updated_at || row.created_at,
    created_at: row.created_at,
    _whatsappPhone: row.contact,
    _googleMapsUrl: row.google_maps_url || undefined,
    _rating: Number.isFinite(ratingNum) ? ratingNum : undefined,
    _reviewsCount: typeof row.reviews_count === "number" ? row.reviews_count : undefined,
    _website: row.website || undefined,
    _address: row.address || undefined,
  };
}

function crmLeadToSupabasePayload(lead: CRMLead): Record<string, unknown> {
  const contact = normalizePhoneKey(lead.contact || lead._whatsappPhone || "") || lead.contact;
  const quoteAmount =
    typeof lead.quote_amount === "number" && lead.quote_amount > 0
      ? lead.quote_amount
      : parseQuoteAmountFromNotes(lead.notes);

  return {
    id: lead.id,
    business_name: lead.business_name,
    city: lead.city || "",
    niche: lead.niche || "Other Businesses",
    contact,
    msg_sent: Boolean(lead.msg_sent),
    replied: Boolean(lead.replied),
    demo_sent: Boolean(lead.demo_sent),
    details_received: Boolean(lead.details_received),
    in_progress: Boolean(lead.in_progress),
    delivered: Boolean(lead.delivered),
    quote_amount: quoteAmount,
    notes: lead.notes || "",
    msg_sent_at: lead.msg_sent_at || null,
    rating: typeof lead._rating === "number" ? lead._rating : null,
    reviews_count: typeof lead._reviewsCount === "number" ? lead._reviewsCount : null,
    website: lead._website || null,
    address: lead._address || null,
    google_maps_url: lead._googleMapsUrl || null,
  };
}

/** Fetch all leads from Supabase ordered newest first */
export async function fetchLeadsFromSupabase(): Promise<CRMLead[] | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("leads")
    .select("*")
    .order("created_at", { ascending: false });

  if (error || !Array.isArray(data)) return null;
  return (data as SupabaseLeadRow[]).map(rowToCRMLead);
}

/** Batch insert newly scraped leads into Supabase, ignoring duplicates by normalized contact */
export async function upsertLeadsToSupabase(
  leads: CRMLead[]
): Promise<{ inserted: number; skipped: number; error?: string }> {
  if (!supabase || leads.length === 0) {
    return { inserted: 0, skipped: 0 };
  }

  const normalizedPayloads = leads.map(crmLeadToSupabasePayload);
  const contacts = normalizedPayloads
    .map((p) => String(p.contact || ""))
    .filter(Boolean);

  // Check existing contacts in DB to report accurate inserted vs skipped counts
  const { data: existingRows, error: lookupError } = await supabase
    .from("leads")
    .select("contact")
    .in("contact", contacts);

  if (lookupError) {
    return { inserted: 0, skipped: 0, error: lookupError.message };
  }

  const existingSet = new Set(
    (existingRows || []).map((r: { contact: string }) => normalizePhoneKey(r.contact))
  );

  const toInsert = normalizedPayloads.filter(
    (p) => !existingSet.has(normalizePhoneKey(String(p.contact || "")))
  );
  const skipped = normalizedPayloads.length - toInsert.length;

  if (toInsert.length === 0) {
    return { inserted: 0, skipped };
  }

  const { error: insertError } = await supabase
    .from("leads")
    .upsert(toInsert, { onConflict: "contact", ignoreDuplicates: true });

  if (insertError) {
    return { inserted: 0, skipped, error: insertError.message };
  }

  return { inserted: toInsert.length, skipped };
}

/** Upsert a single lead update (pipeline checkboxes, quote_amount, notes, msg_sent_at) */
export async function upsertSingleLeadToSupabase(
  lead: CRMLead
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Supabase not configured" };

  const payload = crmLeadToSupabasePayload(lead);
  const { error } = await supabase
    .from("leads")
    .upsert(payload, { onConflict: "contact" });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Load singleton agency settings (id = 'default') from Supabase */
export async function loadAgencySettingsFromSupabase(): Promise<{
  config: OfferSettingsConfig;
  dailyLimit: number;
  batchSize: number;
} | null> {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("agency_settings")
    .select("*")
    .eq("id", "default")
    .maybeSingle();

  if (error || !data) return null;
  const row = data as SupabaseAgencySettingsRow;
  const tpl = row.templates || {};

  return {
    dailyLimit: row.daily_limit || 20,
    batchSize: row.batch_size || 5,
    config: {
      autoAttachMenuQr:
        typeof tpl.autoAttachMenuQr === "boolean"
          ? tpl.autoAttachMenuQr
          : DEFAULT_OFFER_CONFIG.autoAttachMenuQr,
      autoAttachSmartQr:
        typeof tpl.autoAttachSmartQr === "boolean"
          ? tpl.autoAttachSmartQr
          : DEFAULT_OFFER_CONFIG.autoAttachSmartQr,
      preferCustomNicheTemplate:
        typeof tpl.preferCustomNicheTemplate === "boolean"
          ? tpl.preferCustomNicheTemplate
          : DEFAULT_OFFER_CONFIG.preferCustomNicheTemplate,
      baseDemoUrl: row.base_demo_url || "",
      upiId: row.upi_id || "",
      quoteServices:
        Array.isArray(row.pricing) && row.pricing.length > 0
          ? row.pricing
          : DEFAULT_QUOTE_SERVICES,
      presetTemplates: {
        ...DEFAULT_OFFER_CONFIG.presetTemplates,
        ...(tpl.presetTemplates || {}),
      },
      nicheTemplates: {
        ...DEFAULT_OFFER_CONFIG.nicheTemplates,
        ...(tpl.nicheTemplates || {}),
      },
      followUpTemplates: {
        ...DEFAULT_OFFER_CONFIG.followUpTemplates,
        ...(tpl.followUpTemplates || {}),
      },
    },
  };
}

/** Save singleton agency settings (id = 'default') to Supabase */
export async function saveAgencySettingsToSupabase(
  config: OfferSettingsConfig,
  dailyLimit = 20,
  batchSize = 5
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Supabase not configured" };

  const { error } = await supabase.from("agency_settings").upsert(
    {
      id: "default",
      base_demo_url: config.baseDemoUrl,
      upi_id: config.upiId,
      daily_limit: dailyLimit,
      batch_size: batchSize,
      pricing: config.quoteServices,
      templates: {
        autoAttachMenuQr: config.autoAttachMenuQr,
        autoAttachSmartQr: config.autoAttachSmartQr,
        preferCustomNicheTemplate: config.preferCustomNicheTemplate,
        presetTemplates: config.presetTemplates,
        nicheTemplates: config.nicheTemplates,
        followUpTemplates: config.followUpTemplates,
      },
    },
    { onConflict: "id" }
  );

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
