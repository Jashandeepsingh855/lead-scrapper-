import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { createClient, isSupabaseConfigured } from "./supabase/client";
import type { CRMLead } from "./crm-types";
import { exportCSV, parseReviewCountFromNotes } from "./crm";
import {
  DEFAULT_OFFER_CONFIG,
  DEFAULT_QUOTE_SERVICES,
  normalizePhoneKey,
  parseQuoteAmountFromNotes,
  type OfferSettingsConfig,
  type QuoteServiceItem,
} from "./offers";

export { createClient, isSupabaseConfigured };
export const supabase = createClient();

export type SupabaseAuthUser = User;

let cachedAuthUser: User | null = null;
let cachedAuthUserAt = 0;
let inFlightUserPromise: Promise<User | null> | null = null;

let cachedLeads: CRMLead[] | null = null;
let cachedLeadsAt = 0;
let inFlightLeadsPromise: Promise<CRMLead[] | null> | null = null;

let cachedSettings: {
  config: OfferSettingsConfig;
  dailyLimit: number;
  batchSize: number;
} | null = null;
let cachedSettingsAt = 0;
let inFlightSettingsPromise: Promise<{
  config: OfferSettingsConfig;
  dailyLimit: number;
  batchSize: number;
} | null> | null = null;

export function getCachedMemoryLeads(): CRMLead[] | null {
  return cachedLeads;
}

export function getCachedMemorySettings() {
  return cachedSettings;
}

function invalidateLeadsMemoryCache() {
  cachedLeads = null;
  cachedLeadsAt = 0;
}

/** Sign in with email + password */
export async function signInWithEmail(
  email: string,
  password: string
): Promise<{ user: User | null; session: Session | null; error?: string }> {
  const client = createClient();
  if (!client) {
    return {
      user: null,
      session: null,
      error: "Supabase key not configured in .env.local.",
    };
  }
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) return { user: null, session: null, error: error.message };
  return { user: data.user, session: data.session };
}

/** Sign out current user */
export async function signOutUser(): Promise<void> {
  cachedAuthUser = null;
  cachedAuthUserAt = 0;
  inFlightUserPromise = null;
  invalidateLeadsMemoryCache();
  inFlightLeadsPromise = null;
  cachedSettings = null;
  cachedSettingsAt = 0;
  inFlightSettingsPromise = null;
  const client = createClient();
  if (!client) return;
  await client.auth.signOut();
}

/** Fetch current authenticated user with short TTL & local session fast-path */
export async function getCurrentUser(): Promise<User | null> {
  const client = createClient();
  if (!client) return null;

  const now = Date.now();
  if (cachedAuthUser && now - cachedAuthUserAt < 30_000) {
    return cachedAuthUser;
  }
  if (inFlightUserPromise) {
    return inFlightUserPromise;
  }

  inFlightUserPromise = (async () => {
    try {
      // Fast local session check avoids extra auth round-trip on client route switches;
      // Server Components (requirePageUser) and proxy.ts still validate via auth.getUser().
      const { data: sessionData } = await client.auth.getSession();
      if (sessionData.session?.user) {
        cachedAuthUser = sessionData.session.user;
        cachedAuthUserAt = Date.now();
        return cachedAuthUser;
      }

      const { data, error } = await client.auth.getUser();
      if (error || !data.user) {
        cachedAuthUser = null;
        return null;
      }
      cachedAuthUser = data.user;
      cachedAuthUserAt = Date.now();
      return data.user;
    } finally {
      inFlightUserPromise = null;
    }
  })();

  return inFlightUserPromise;
}

/** Subscribe to Supabase auth state changes */
export function subscribeAuthChanges(
  callback: (event: AuthChangeEvent, user: User | null) => void
): () => void {
  const client = createClient();
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((event, session) => {
    cachedAuthUser = session?.user ?? null;
    cachedAuthUserAt = Date.now();
    if (event === "SIGNED_OUT") {
      invalidateLeadsMemoryCache();
      cachedSettings = null;
      cachedSettingsAt = 0;
    }
    callback(event, session?.user ?? null);
  });
  return () => data.subscription.unsubscribe();
}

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
  const parsedRowReviews =
    row.reviews_count !== null && row.reviews_count !== undefined
      ? Number(row.reviews_count)
      : undefined;
  const reviewsCount =
    typeof parsedRowReviews === "number" && Number.isFinite(parsedRowReviews) && parsedRowReviews >= 0
      ? Math.trunc(parsedRowReviews)
      : parseReviewCountFromNotes(row.notes);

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
    _reviewsCount: reviewsCount,
    _website: row.website || undefined,
    _address: row.address || undefined,
  };
}

function crmLeadToSupabasePayload(
  lead: CRMLead,
  options?: { userId?: string; includeReviewsCount?: boolean }
): Record<string, unknown> {
  const contact = normalizePhoneKey(lead.contact || lead._whatsappPhone || "") || lead.contact;
  const quoteAmount =
    typeof lead.quote_amount === "number" && lead.quote_amount > 0
      ? lead.quote_amount
      : parseQuoteAmountFromNotes(lead.notes);
  const includeReviews = options?.includeReviewsCount !== false;
  const cleanReviews =
    typeof lead._reviewsCount === "number" && Number.isFinite(lead._reviewsCount)
      ? Math.max(0, Math.trunc(lead._reviewsCount))
      : null;

  return {
    id: lead.id,
    ...(options?.userId ? { user_id: options.userId } : {}),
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
    ...(includeReviews ? { reviews_count: cleanReviews } : {}),
    website: lead._website || null,
    address: lead._address || null,
    google_maps_url: lead._googleMapsUrl || null,
  };
}

let leadsHasUserIdColumn: boolean | null = null;
let leadsHasReviewsCountColumn: boolean | null = null;
let settingsHasUserIdColumn: boolean | null = null;

function isSchemaColumnOrConflictError(
  err: { message?: string; code?: string; details?: string } | null | undefined
): boolean {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = `${err.message || ""} ${err.details || ""}`.toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    code === "42P10" ||
    msg.includes("user_id") ||
    msg.includes("reviews_count") ||
    msg.includes("on conflict")
  );
}

function stripUnsupportedColumnsFromError(
  err: { message?: string; code?: string; details?: string } | null | undefined
): void {
  const msg = `${err?.message || ""} ${err?.details || ""}`.toLowerCase();
  if (msg.includes("reviews_count")) {
    leadsHasReviewsCountColumn = false;
  }
  if (msg.includes("user_id") || msg.includes("on conflict")) {
    leadsHasUserIdColumn = false;
  }
  if (!msg.includes("reviews_count") && !msg.includes("user_id") && !msg.includes("on conflict")) {
    leadsHasUserIdColumn = false;
  }
}

async function detectLeadsHasUserId(): Promise<boolean> {
  if (leadsHasUserIdColumn !== null) return leadsHasUserIdColumn;
  if (!supabase) return false;
  const { error } = await supabase.from("leads").select("user_id").limit(1);
  if (error) {
    if (isSchemaColumnOrConflictError(error)) {
      leadsHasUserIdColumn = false;
    }
    return false;
  }
  leadsHasUserIdColumn = true;
  return true;
}

/** Fetch all leads belonging to the current signed-in user ordered newest first (coalesced) */
export async function fetchLeadsFromSupabase(
  options?: { force?: boolean }
): Promise<CRMLead[] | null> {
  if (!supabase) return null;
  const client = supabase;

  if (!options?.force && cachedLeads !== null && Date.now() - cachedLeadsAt < 2_500) {
    return cachedLeads;
  }
  if (inFlightLeadsPromise) {
    return inFlightLeadsPromise;
  }

  inFlightLeadsPromise = (async () => {
    try {
      const user = await getCurrentUser();
      if (!user) return null;

      if (await detectLeadsHasUserId()) {
        const { data, error } = await client
          .from("leads")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false });

        if (!error && Array.isArray(data)) {
          const rows = (data as SupabaseLeadRow[]).map(rowToCRMLead);
          cachedLeads = rows;
          cachedLeadsAt = Date.now();
          return rows;
        }
        if (!isSchemaColumnOrConflictError(error)) return null;
        leadsHasUserIdColumn = false;
      }

      const { data, error } = await client
        .from("leads")
        .select("*")
        .order("created_at", { ascending: false });

      if (error || !Array.isArray(data)) return null;
      const rows = (data as SupabaseLeadRow[]).map(rowToCRMLead);
      cachedLeads = rows;
      cachedLeadsAt = Date.now();
      return rows;
    } finally {
      inFlightLeadsPromise = null;
    }
  })();

  return inFlightLeadsPromise;
}

/** Batch insert newly scraped leads into Supabase, ignoring duplicates by normalized contact */
export async function upsertLeadsToSupabase(
  leads: CRMLead[]
): Promise<{ inserted: number; skipped: number; error?: string }> {
  if (!supabase || leads.length === 0) {
    return { inserted: 0, skipped: 0 };
  }
  const user = await getCurrentUser();
  if (!user) return { inserted: 0, skipped: 0, error: "Sign in required" };

  const useUserScope = await detectLeadsHasUserId();
  const normalizedPayloads = leads.map((l) =>
    crmLeadToSupabasePayload(l, {
      userId: useUserScope ? user.id : undefined,
      includeReviewsCount: leadsHasReviewsCountColumn !== false,
    })
  );
  const contacts = normalizedPayloads
    .map((p) => String(p.contact || ""))
    .filter(Boolean);

  // Check existing contacts to report accurate inserted vs skipped counts
  let existingQuery = supabase.from("leads").select("contact").in("contact", contacts);
  if (useUserScope) existingQuery = existingQuery.eq("user_id", user.id);

  const { data: existingRows, error: lookupError } = await existingQuery;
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

  const { error: insertError } = await supabase.from("leads").upsert(toInsert, {
    onConflict: useUserScope ? "user_id,contact" : "contact",
    ignoreDuplicates: true,
  });

  if (insertError) {
    if (isSchemaColumnOrConflictError(insertError)) {
      stripUnsupportedColumnsFromError(insertError);
      const retryInsert = toInsert.map((row) => {
        const copy = { ...row };
        if (leadsHasUserIdColumn === false) delete copy.user_id;
        if (leadsHasReviewsCountColumn === false) delete copy.reviews_count;
        return copy;
      });
      const retryScope = leadsHasUserIdColumn !== false && useUserScope;
      const retry = await supabase.from("leads").upsert(retryInsert, {
        onConflict: retryScope ? "user_id,contact" : "contact",
        ignoreDuplicates: true,
      });
      if (retry.error) {
        if (isSchemaColumnOrConflictError(retry.error)) {
          stripUnsupportedColumnsFromError(retry.error);
          const secondRetry = retryInsert.map((row) => {
            const copy = { ...row };
            if (leadsHasUserIdColumn === false) delete copy.user_id;
            if (leadsHasReviewsCountColumn === false) delete copy.reviews_count;
            return copy;
          });
          const res2 = await supabase.from("leads").upsert(secondRetry, {
            onConflict: "contact",
            ignoreDuplicates: true,
          });
          if (res2.error) return { inserted: 0, skipped, error: res2.error.message };
          invalidateLeadsMemoryCache();
          return { inserted: secondRetry.length, skipped };
        }
        return { inserted: 0, skipped, error: retry.error.message };
      }
      invalidateLeadsMemoryCache();
      return { inserted: retryInsert.length, skipped };
    }
    return { inserted: 0, skipped, error: insertError.message };
  }

  invalidateLeadsMemoryCache();
  return { inserted: toInsert.length, skipped };
}

/** Upsert a single lead update (pipeline checkboxes, quote_amount, notes, msg_sent_at) */
export async function upsertSingleLeadToSupabase(
  lead: CRMLead
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const useUserScope = await detectLeadsHasUserId();
  const payload = crmLeadToSupabasePayload(lead, {
    userId: useUserScope ? user.id : undefined,
    includeReviewsCount: leadsHasReviewsCountColumn !== false,
  });
  const { error } = await supabase
    .from("leads")
    .upsert(payload, { onConflict: useUserScope ? "user_id,contact" : "contact" });

  if (error) {
    if (isSchemaColumnOrConflictError(error)) {
      stripUnsupportedColumnsFromError(error);
      const retryScope = leadsHasUserIdColumn !== false && useUserScope;
      const legacyPayload = crmLeadToSupabasePayload(lead, {
        userId: retryScope ? user.id : undefined,
        includeReviewsCount: leadsHasReviewsCountColumn !== false,
      });
      const retry = await supabase.from("leads").upsert(legacyPayload, {
        onConflict: retryScope ? "user_id,contact" : "contact",
      });
      if (retry.error) {
        if (isSchemaColumnOrConflictError(retry.error)) {
          stripUnsupportedColumnsFromError(retry.error);
          const fallbackPayload = crmLeadToSupabasePayload(lead, {
            includeReviewsCount: false,
          });
          const res2 = await supabase
            .from("leads")
            .upsert(fallbackPayload, { onConflict: "contact" });
          if (res2.error) return { ok: false, error: res2.error.message };
          invalidateLeadsMemoryCache();
          return { ok: true };
        }
        return { ok: false, error: retry.error.message };
      }
      invalidateLeadsMemoryCache();
      return { ok: true };
    }
    return { ok: false, error: error.message };
  }
  invalidateLeadsMemoryCache();
  return { ok: true };
}

/** Delete a batch of leads using the active table schema */
export async function deleteLeadsFromSupabase(
  leadIds: string[]
): Promise<{ deleted: number; error?: string }> {
  if (!supabase || leadIds.length === 0) return { deleted: 0 };
  const user = await getCurrentUser();
  if (!user) return { deleted: 0, error: "Sign in required" };

  const useUserScope = await detectLeadsHasUserId();
  let deleted = 0;

  for (let i = 0; i < leadIds.length; i += 200) {
    const chunk = leadIds.slice(i, i + 200);
    let q = supabase.from("leads").delete().in("id", chunk);
    if (useUserScope) q = q.eq("user_id", user.id);

    const { error } = await q;
    if (error) return { deleted, error: error.message };
    deleted += chunk.length;
  }

  invalidateLeadsMemoryCache();
  return { deleted };
}

/** Delete all saved leads (and derived batches) using the actual leads schema */
export async function deleteAllLeadsFromSupabase(): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const useUserScope = await detectLeadsHasUserId();
  const { error } = useUserScope
    ? await supabase.from("leads").delete().eq("user_id", user.id)
    : await supabase.from("leads").delete().not("id", "is", null);

  if (error) return { ok: false, error: error.message };
  cachedLeads = [];
  cachedLeadsAt = Date.now();
  return { ok: true };
}

/** Load user agency settings from Supabase (coalesced + cached) */
export async function loadAgencySettingsFromSupabase(): Promise<{
  config: OfferSettingsConfig;
  dailyLimit: number;
  batchSize: number;
} | null> {
  if (!supabase) return null;
  const client = supabase;

  if (cachedSettings && Date.now() - cachedSettingsAt < 30_000) {
    return cachedSettings;
  }
  if (inFlightSettingsPromise) {
    return inFlightSettingsPromise;
  }

  inFlightSettingsPromise = (async () => {
    try {
      const user = await getCurrentUser();
      if (!user) return null;

      let data: SupabaseAgencySettingsRow | null = null;
      let error: { message?: string; code?: string; details?: string } | null = null;

      if (settingsHasUserIdColumn !== false) {
        const res = await client
          .from("agency_settings")
          .select("*")
          .eq("user_id", user.id)
          .maybeSingle();
        data = res.data as SupabaseAgencySettingsRow | null;
        error = res.error;
        if (error && isSchemaColumnOrConflictError(error)) {
          settingsHasUserIdColumn = false;
        } else if (!error) {
          settingsHasUserIdColumn = true;
        }
      }

      if (settingsHasUserIdColumn === false) {
        const res = await client.from("agency_settings").select("*").limit(1).maybeSingle();
        data = res.data as SupabaseAgencySettingsRow | null;
        error = res.error;
      }

      if (error || !data) return null;
      const row = data;
      const tpl = row.templates || {};

      const parsed = {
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
          menuQrUrl: typeof tpl.menuQrUrl === "string" ? tpl.menuQrUrl : "",
          allInOneQrUrl: typeof tpl.allInOneQrUrl === "string" ? tpl.allInOneQrUrl : "",
          menuQrImage: typeof tpl.menuQrImage === "string" ? tpl.menuQrImage : "",
          allInOneQrImage: typeof tpl.allInOneQrImage === "string" ? tpl.allInOneQrImage : "",
          categoryDemoUrls: {
            ...DEFAULT_OFFER_CONFIG.categoryDemoUrls,
            ...(tpl.categoryDemoUrls || {}),
          },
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
          categoryColdTemplates: {
            ...DEFAULT_OFFER_CONFIG.categoryColdTemplates,
            ...(tpl.categoryColdTemplates || {}),
          },
          followUpTemplates: {
            ...DEFAULT_OFFER_CONFIG.followUpTemplates,
            ...(tpl.followUpTemplates || {}),
          },
        },
      };
      cachedSettings = parsed;
      cachedSettingsAt = Date.now();
      return parsed;
    } finally {
      inFlightSettingsPromise = null;
    }
  })();

  return inFlightSettingsPromise;
}

/** Save user agency settings to Supabase */
export async function saveAgencySettingsToSupabase(
  config: OfferSettingsConfig,
  dailyLimit = 20,
  batchSize = 5
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "Supabase not configured" };
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Sign in required" };

  const basePayload = {
    base_demo_url: config.baseDemoUrl,
    upi_id: config.upiId,
    daily_limit: dailyLimit,
    batch_size: batchSize,
    pricing: config.quoteServices,
    templates: {
      autoAttachMenuQr: config.autoAttachMenuQr,
      autoAttachSmartQr: config.autoAttachSmartQr,
      preferCustomNicheTemplate: config.preferCustomNicheTemplate,
      menuQrUrl: config.menuQrUrl,
      allInOneQrUrl: config.allInOneQrUrl,
      menuQrImage: config.menuQrImage || "",
      allInOneQrImage: config.allInOneQrImage || "",
      categoryDemoUrls: config.categoryDemoUrls,
      presetTemplates: config.presetTemplates,
      nicheTemplates: config.nicheTemplates,
      categoryColdTemplates: config.categoryColdTemplates,
      followUpTemplates: config.followUpTemplates,
    },
  };

  if (settingsHasUserIdColumn !== false) {
    const { error } = await supabase.from("agency_settings").upsert(
      {
        id: user.id,
        user_id: user.id,
        ...basePayload,
      },
      { onConflict: "user_id" }
    );
    if (!error) {
      settingsHasUserIdColumn = true;
      cachedSettings = { config, dailyLimit, batchSize };
      cachedSettingsAt = Date.now();
      return { ok: true };
    }
    if (!isSchemaColumnOrConflictError(error)) {
      return { ok: false, error: error.message };
    }
    settingsHasUserIdColumn = false;
  }

  const { error: legacyErr } = await supabase
    .from("agency_settings")
    .upsert({ id: "default", ...basePayload }, { onConflict: "id" });

  if (legacyErr) return { ok: false, error: legacyErr.message };
  cachedSettings = { config, dailyLimit, batchSize };
  cachedSettingsAt = Date.now();
  return { ok: true };
}
