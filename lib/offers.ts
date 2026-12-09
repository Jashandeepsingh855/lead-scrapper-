import type { CRMLead } from "./crm-types";
import type { ScrapedLead } from "./types";
import { renderPitchMessage } from "./whatsapp";

export type NicheCategory = "hospitality" | "medical" | "retail" | "other";

export type NicheFilter = "all" | NicheCategory;

export type ServicePresetId =
  | "hospitality_bundle"
  | "menu_redesign"
  | "smart_qr"
  | "custom_niche";

export type ScriptStageId = "initial" | "cold" | "followup_48h" | "followup_5d";

export interface LeadTemplateOverride {
  mode: "preset" | "custom";
  presetId?: ServicePresetId;
  customTemplate?: string;
  customDemoUrl?: string;
}

export interface QuoteServiceItem {
  id: string;
  label: string;
  price: number;
}

export interface NicheMeta {
  id: NicheCategory;
  label: string;
  shortLabel: string;
  badgeClass: string;
}

export const NICHE_CATEGORIES: NicheMeta[] = [
  {
    id: "hospitality",
    label: "Cafés & Restaurants",
    shortLabel: "Cafés & Food",
    badgeClass: "bg-[#FAF4E6] text-[#78350F] border-[#F2E6CA]",
  },
  {
    id: "medical",
    label: "Hospitals & Clinics",
    shortLabel: "Medical",
    badgeClass: "bg-[#E9F7EF] text-[#14532D] border-[#D3EFE0]",
  },
  {
    id: "retail",
    label: "Clothing, Salons & Retail",
    shortLabel: "Clothing & Retail",
    badgeClass: "bg-[#F1EEFC] text-[#3B2E7E] border-[#E3DDFB]",
  },
  {
    id: "other",
    label: "Other Businesses",
    shortLabel: "Other",
    badgeClass: "bg-[#F4F5F7] text-slate-600 border-[#E5E7EB]",
  },
];

export const DEFAULT_QUOTE_SERVICES: QuoteServiceItem[] = [
  { id: "menu_redesign", label: "Menu Redesign", price: 1499 },
  { id: "digital_qr_menu", label: "Digital QR Menu", price: 999 },
  { id: "smart_qr_stand", label: "All-in-One Smart QR Standee", price: 999 },
  { id: "hospitality_bundle", label: "Full Hospitality Bundle", price: 2199 },
];

export type WhatsAppAppPreference = "business" | "standard";

export interface OfferSettingsConfig {
  autoAttachMenuQr: boolean;
  autoAttachSmartQr: boolean;
  preferCustomNicheTemplate: boolean;
  activeCategoryMessageMode: "pitch" | "cold";
  whatsappApp?: WhatsAppAppPreference;
  baseDemoUrl: string;
  menuQrUrl: string;
  allInOneQrUrl: string;
  menuQrImage?: string;
  allInOneQrImage?: string;
  categoryDemoUrls: Record<NicheCategory, string>;
  upiId: string;
  quoteServices: QuoteServiceItem[];
  presetTemplates: {
    menu_redesign: string;
    smart_qr: string;
    hospitality_bundle: string;
  };
  nicheTemplates: Record<NicheCategory, string>;
  categoryColdTemplates: Record<NicheCategory, string>;
  followUpTemplates: {
    followup_48h: string;
    followup_5d: string;
  };
}

export const SERVICE_PRESET_LABELS: Record<ServicePresetId, string> = {
  hospitality_bundle: "Combined Bundle",
  menu_redesign: "Menu Redesign Only",
  smart_qr: "All-in-One Smart QR",
  custom_niche: "Category Pitch",
};

export const DEFAULT_OFFER_CONFIG: OfferSettingsConfig = {
  autoAttachMenuQr: true,
  autoAttachSmartQr: true,
  preferCustomNicheTemplate: false,
  activeCategoryMessageMode: "pitch",
  whatsappApp: "business",
  baseDemoUrl: "",
  menuQrUrl: "",
  allInOneQrUrl: "",
  menuQrImage: "",
  allInOneQrImage: "",
  categoryDemoUrls: {
    hospitality: "",
    medical: "",
    retail: "",
    other: "",
  },
  upiId: "",
  quoteServices: DEFAULT_QUOTE_SERVICES,
  presetTemplates: {
    menu_redesign:
      "Hi {{business_name}} team! Came across your listing in {{city}} and noticed you could convert far more walk-in guests by upgrading paper/PDF menus into a custom high-converting print & web QR Menu. I mocked up a quick sample concept{{demo_link}} — would you like to take a look?",
    smart_qr:
      "Hi {{business_name}} team! Found you in {{city}} on Google Maps. We set up custom branded All-in-One Smart QR & NFC Stands that give your customers 1-tap access to Google Reviews, One-Tap Contact Save & Call, Direct WhatsApp Chat, Instagram, and Website links{{demo_link}}. Open to seeing a quick demo for {{business_name}}?",
    hospitality_bundle:
      "Hi {{business_name}} team! Saw your place in {{city}} on Google Maps. We help cafés & restaurants boost repeat orders and 5-star reviews with a complete growth bundle:\n1) Custom Menu Redesign + Interactive Web QR Menu\n2) Branded All-in-One Smart QR Stand (Google Reviews + 1-Tap Contact Save + Direct WhatsApp + Instagram){{demo_link}}\nWould you like me to share a quick demo tailored for {{business_name}}?",
  },
  nicheTemplates: {
    hospitality:
      "Hi {{business_name}} team! Saw your place in {{city}} on Google Maps. We help cafés & restaurants boost repeat table orders and 5-star Google reviews with a custom Menu Redesign + Interactive QR Menu + Google Review preview{{demo_link}}. Want me to send over your live preview?",
    medical:
      "Hi {{business_name}} team! Found your clinic in {{city}} on Google Maps. We help clinics get consistent 5-star patient reviews and instant appointment inquiries using an All-in-One Smart QR & NFC Desk Stand (Google Reviews + 1-Tap Contact Save + Direct Call/WhatsApp){{demo_link}}. Want to see how it looks for your reception?",
    retail:
      "Hi {{business_name}} team! Came across your store in {{city}} on Google Maps. We build custom All-in-One Smart QR Counter Stands for clothing & retail stores so shoppers get 1-tap access to Google Reviews, Save Contact & Call, Direct WhatsApp, and Instagram{{demo_link}}. Want to see a quick demo?",
    other:
      "Hi {{business_name}} team! Found your business in {{city}} on Google Maps. We build custom All-in-One Smart QR Cards & Stands for Google Reviews, 1-Tap Contact Save, Direct Call, WhatsApp, and Website links{{demo_link}}. Would you like a quick preview?",
  },
  categoryColdTemplates: {
    hospitality:
      "Hey {{business_name}}! Quick note — noticed your menu & Google listing in {{city}}. I put together a quick Menu Redesign + Interactive QR Menu & Review preview for you{{demo_link}}. Mind if I send it over?",
    medical:
      "Hey {{business_name}}! Quick question — are you looking to grow 5-star Google reviews & direct WhatsApp bookings in {{city}}? Built a quick Smart QR Desk Stand demo for your clinic{{demo_link}}.",
    retail:
      "Hey {{business_name}}! Quick note — we build custom All-in-One Smart QR Counter Stands for stores in {{city}} (Google Reviews + 1-Tap Contact Save/Call + WhatsApp + Instagram){{demo_link}}. Open to seeing a 10-second preview?",
    other:
      "Hey {{business_name}}! Quick question — we set up custom All-in-One Smart QR Stands in {{city}} for instant Google Reviews, 1-Tap Contact Save/Call, WhatsApp & IG{{demo_link}}. Want to take a quick look?",
  },
  followUpTemplates: {
    followup_48h:
      "Hi {{business_name}} team, quick follow-up in case my earlier message got buried! I finished putting together a custom preview link for {{business_name}} in {{city}}{{demo_link}}. Let me know if you'd like me to customize anything on it.",
    followup_5d:
      "Hi {{business_name}} team! Sharing one last note on the Smart QR & digital growth setup for your {{city}} location{{demo_link}}. Whenever you're ready to boost Google reviews & repeat walk-ins, just reply here and we'll get it live in 24 hours!",
  },
};

const OFFER_SETTINGS_STORAGE_KEY = "leadflow_offer_settings_v1";

function mergeNicheRecord(
  defaults: Record<NicheCategory, string>,
  incoming?: Partial<Record<NicheCategory, string>> | null
): Record<NicheCategory, string> {
  return {
    hospitality:
      typeof incoming?.hospitality === "string" ? incoming.hospitality : defaults.hospitality,
    medical: typeof incoming?.medical === "string" ? incoming.medical : defaults.medical,
    retail: typeof incoming?.retail === "string" ? incoming.retail : defaults.retail,
    other: typeof incoming?.other === "string" ? incoming.other : defaults.other,
  };
}

/** Safe, non-clobbering merge for localStorage & Supabase OfferSettingsConfig */
export function mergeOfferSettings(
  parsed?: (Partial<OfferSettingsConfig> & { demoLink?: string }) | null,
  baseDemoOverride?: string,
  upiOverride?: string,
  pricingOverride?: QuoteServiceItem[] | null
): OfferSettingsConfig {
  const safeParsed = parsed || {};
  return {
    autoAttachMenuQr:
      typeof safeParsed.autoAttachMenuQr === "boolean"
        ? safeParsed.autoAttachMenuQr
        : DEFAULT_OFFER_CONFIG.autoAttachMenuQr,
    autoAttachSmartQr:
      typeof safeParsed.autoAttachSmartQr === "boolean"
        ? safeParsed.autoAttachSmartQr
        : DEFAULT_OFFER_CONFIG.autoAttachSmartQr,
    preferCustomNicheTemplate:
      typeof safeParsed.preferCustomNicheTemplate === "boolean"
        ? safeParsed.preferCustomNicheTemplate
        : DEFAULT_OFFER_CONFIG.preferCustomNicheTemplate,
    activeCategoryMessageMode:
      safeParsed.activeCategoryMessageMode === "cold" ? "cold" : "pitch",
    whatsappApp:
      safeParsed.whatsappApp === "standard" ? "standard" : "business",
    baseDemoUrl:
      typeof baseDemoOverride === "string"
        ? baseDemoOverride
        : typeof safeParsed.baseDemoUrl === "string"
        ? safeParsed.baseDemoUrl
        : typeof safeParsed.demoLink === "string"
        ? safeParsed.demoLink
        : "",
    menuQrUrl: typeof safeParsed.menuQrUrl === "string" ? safeParsed.menuQrUrl : "",
    allInOneQrUrl:
      typeof safeParsed.allInOneQrUrl === "string" ? safeParsed.allInOneQrUrl : "",
    menuQrImage: typeof safeParsed.menuQrImage === "string" ? safeParsed.menuQrImage : "",
    allInOneQrImage:
      typeof safeParsed.allInOneQrImage === "string" ? safeParsed.allInOneQrImage : "",
    categoryDemoUrls: mergeNicheRecord(
      DEFAULT_OFFER_CONFIG.categoryDemoUrls,
      safeParsed.categoryDemoUrls
    ),
    upiId:
      typeof upiOverride === "string"
        ? upiOverride
        : typeof safeParsed.upiId === "string"
        ? safeParsed.upiId
        : "",
    quoteServices:
      Array.isArray(pricingOverride) && pricingOverride.length > 0
        ? pricingOverride
        : Array.isArray(safeParsed.quoteServices) && safeParsed.quoteServices.length > 0
        ? safeParsed.quoteServices
        : DEFAULT_QUOTE_SERVICES,
    presetTemplates: {
      menu_redesign:
        typeof safeParsed.presetTemplates?.menu_redesign === "string"
          ? safeParsed.presetTemplates.menu_redesign
          : DEFAULT_OFFER_CONFIG.presetTemplates.menu_redesign,
      smart_qr:
        typeof safeParsed.presetTemplates?.smart_qr === "string"
          ? safeParsed.presetTemplates.smart_qr
          : DEFAULT_OFFER_CONFIG.presetTemplates.smart_qr,
      hospitality_bundle:
        typeof safeParsed.presetTemplates?.hospitality_bundle === "string"
          ? safeParsed.presetTemplates.hospitality_bundle
          : DEFAULT_OFFER_CONFIG.presetTemplates.hospitality_bundle,
    },
    nicheTemplates: mergeNicheRecord(
      DEFAULT_OFFER_CONFIG.nicheTemplates,
      safeParsed.nicheTemplates
    ),
    categoryColdTemplates: mergeNicheRecord(
      DEFAULT_OFFER_CONFIG.categoryColdTemplates,
      safeParsed.categoryColdTemplates
    ),
    followUpTemplates: {
      followup_48h:
        typeof safeParsed.followUpTemplates?.followup_48h === "string"
          ? safeParsed.followUpTemplates.followup_48h
          : DEFAULT_OFFER_CONFIG.followUpTemplates.followup_48h,
      followup_5d:
        typeof safeParsed.followUpTemplates?.followup_5d === "string"
          ? safeParsed.followUpTemplates.followup_5d
          : DEFAULT_OFFER_CONFIG.followUpTemplates.followup_5d,
    },
  };
}

/** Persistence adapter for OfferSettingsConfig (synced with Supabase agency_settings) */
export function loadOfferSettings(): OfferSettingsConfig {
  if (typeof window === "undefined") return DEFAULT_OFFER_CONFIG;
  try {
    const raw = localStorage.getItem(OFFER_SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_OFFER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<OfferSettingsConfig> & { demoLink?: string };
    return mergeOfferSettings(parsed);
  } catch {
    return DEFAULT_OFFER_CONFIG;
  }
}

export function saveOfferSettings(config: OfferSettingsConfig): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(OFFER_SETTINGS_STORAGE_KEY, JSON.stringify(config));
  } catch {}
}

const EXPLICIT_HOSPITALITY_RE =
  /\b(cafes?|coffee|restaurants?|bistros?|baker(?:y|ies)|pastr(?:y|ies)|pizzas?|burgers?|diners?|dhabas?|kitchens?|catering|eater(?:y|ies)|ice\s*creams?|chai|tea\s*(?:stall|shop|house|bar)|sweets?|biryani|momos|tiffin|hospitality)\b/i;

const EXPLICIT_CLOTHING_RE =
  /\b(textiles?|cloth(?:es|ing|ier)?|garments?|apparels?|wear|menswear|womenswear|kidswear|footwear|tailors?|sarees?|kurtas?|lehengas?|drapers?|fabrics?|handloom|fashion|boutiques?|vastra|emporiums?)\b/i;

const NICHE_KEYWORDS: Record<Exclude<NicheCategory, "other">, RegExp> = {
  hospitality:
    /\b(cafes?|coffee|restaurants?|bistros?|baker(?:y|ies)|pastr(?:y|ies)|pizzas?|burgers?|diners?|tea|chai|lounge|food|dhabas?|sweets?|kitchens?|bars?|pubs?|ice\s*cream|juice|eater(?:y|ies)|catering|hospitality)\b/i,
  medical:
    /\b(hospitals?|clinics?|dentists?|dental|doctors?|medical|pharmac(?:y|ies)|chemists?|health|physio|diagnostics?|eye|ortho|vet|pathology|labs?|nursing|implant)\b/i,
  retail:
    /\b(textiles?|cloth(?:es|ing|ier)?|garments?|apparels?|wear|menswear|womenswear|kidswear|footwear|tailors?|sarees?|kurtas?|lehengas?|drapers?|fabrics?|handloom|showrooms?|fashion|salons?|spas?|gyms?|fitness|yoga|boutiques?|shops?|stores?|retails?|electronics|marts?|supermarkets?|jewel(?:lery|ry|ers?)?|barbers?|beauty|studios?|parlours?|parlors?|hardware|furniture|emporiums?|vastra)\b/i,
};

const MENU_URL_PATTERN = /\b(menu|qr-menu|menu-qr|menu_qr)\b/i;

export function isMenuDemoUrl(url: string): boolean {
  return MENU_URL_PATTERN.test(url.trim());
}

function classifyText(text: string): NicheCategory | null {
  const clean = text.trim();
  if (!clean) return null;

  const isClothingOrTextile = EXPLICIT_CLOTHING_RE.test(clean);
  const isFoodOrCafe = EXPLICIT_HOSPITALITY_RE.test(clean);

  // Explicit retail/clothing/textile signals beat ambiguous hospitality keywords like "bar" or "tea"
  if (isClothingOrTextile && !isFoodOrCafe) return "retail";
  if (NICHE_KEYWORDS.medical.test(clean)) return "medical";
  if (NICHE_KEYWORDS.hospitality.test(clean) && !isClothingOrTextile) return "hospitality";
  if (NICHE_KEYWORDS.retail.test(clean)) return "retail";
  if (NICHE_KEYWORDS.hospitality.test(clean)) return "hospitality";
  return null;
}

/** Classify raw Google Maps category / title / search query into one of 4 business niche sections */
export function classifyNiche(
  category?: string,
  title?: string,
  searchQuery?: string
): NicheCategory {
  const categoryTrimmed = (category ?? "").trim();
  const titleTrimmed = (title ?? "").trim();
  const titleMatch = classifyText(titleTrimmed);

  // Explicit clothing/textile signals in business title always beat stale hospitality labels
  if (EXPLICIT_CLOTHING_RE.test(titleTrimmed) && !EXPLICIT_HOSPITALITY_RE.test(titleTrimmed)) {
    return "retail";
  }

  // Trust explicit canonical CRM niche labels when non-generic
  if (categoryTrimmed === "Hospitals & Clinics") return "medical";
  if (categoryTrimmed === "Clothing, Salons & Retail") return "retail";

  const categoryMatch = classifyText(categoryTrimmed);
  if (categoryMatch) return categoryMatch;

  if (titleMatch) return titleMatch;

  return classifyText(searchQuery ?? "") ?? "other";
}

export function getNicheMeta(niche: NicheCategory): NicheMeta {
  return NICHE_CATEGORIES.find((c) => c.id === niche) || NICHE_CATEGORIES[3];
}

function pickNonEmptyTemplate(value: string | undefined, fallback: string): string {
  return value && value.trim().length > 0 ? value : fallback;
}

/** Smart niche-to-pitch auto-selection enforcing strict Smart QR isolation for non-hospitality leads */
export function resolveDefaultOfferForNiche(
  niche: NicheCategory,
  config: OfferSettingsConfig
): ServicePresetId {
  const customPitch = config.nicheTemplates?.[niche]?.trim() ?? "";
  const defaultPitch = DEFAULT_OFFER_CONFIG.nicheTemplates[niche].trim();
  const hasCustomCategoryPitch = customPitch.length > 0 && customPitch !== defaultPitch;

  if (niche === "hospitality") {
    if (config.preferCustomNicheTemplate || hasCustomCategoryPitch) return "custom_niche";
    if (config.autoAttachMenuQr && config.autoAttachSmartQr) return "hospitality_bundle";
    if (config.autoAttachMenuQr) return "menu_redesign";
    if (config.autoAttachSmartQr) return "smart_qr";
    return "hospitality_bundle";
  }

  // Strictly exclude Menu QR / Menu Redesign for clothing, retail, medical, and general leads
  if (config.preferCustomNicheTemplate || hasCustomCategoryPitch) return "custom_niche";
  return "smart_qr";
}

/** Returns the active raw pitch template string for a given preset + niche */
export function resolveOfferTemplate(
  presetId: ServicePresetId,
  niche: NicheCategory,
  config: OfferSettingsConfig
): string {
  // Never serve menu templates to non-hospitality leads from auto presets
  const safePreset: ServicePresetId =
    niche !== "hospitality" &&
    (presetId === "hospitality_bundle" || presetId === "menu_redesign")
      ? "smart_qr"
      : presetId;
  if (safePreset === "custom_niche") {
    return pickNonEmptyTemplate(
      config.nicheTemplates?.[niche],
      DEFAULT_OFFER_CONFIG.nicheTemplates[niche]
    );
  }
  return pickNonEmptyTemplate(
    config.presetTemplates?.[safePreset],
    DEFAULT_OFFER_CONFIG.presetTemplates[safePreset]
  );
}

/**
 * Resolve Demo Base URL per category:
 * - Hospitality uses menuQrUrl -> categoryDemoUrls.hospitality -> baseDemoUrl -> allInOneQrUrl
 * - Non-hospitality (clothing/retail/medical/other) strictly selects allInOneQrUrl,
 *   categoryDemoUrls[niche], shared retail/other Smart QR URL, or baseDemoUrl ONLY if not a menu demo URL
 */
export function resolveDemoUrlForNiche(
  niche: NicheCategory,
  config: OfferSettingsConfig,
  override?: LeadTemplateOverride
): string {
  if (override?.customDemoUrl?.trim()) {
    return override.customDemoUrl.trim();
  }

  if (niche !== "hospitality") {
    const dedicatedSmartQr = config.allInOneQrUrl?.trim();
    if (dedicatedSmartQr && !isMenuDemoUrl(dedicatedSmartQr)) {
      return dedicatedSmartQr;
    }
    const directCategoryUrl = config.categoryDemoUrls?.[niche]?.trim();
    if (directCategoryUrl && !isMenuDemoUrl(directCategoryUrl)) {
      return directCategoryUrl;
    }
    const sharedSmartQrUrl =
      config.categoryDemoUrls?.retail?.trim() ||
      config.categoryDemoUrls?.other?.trim() ||
      "";
    if (sharedSmartQrUrl && !isMenuDemoUrl(sharedSmartQrUrl)) {
      return sharedSmartQrUrl;
    }
    const base = config.baseDemoUrl.trim();
    return base && !isMenuDemoUrl(base) ? base : "";
  }

  return (
    config.menuQrUrl?.trim() ||
    config.categoryDemoUrls?.hospitality?.trim() ||
    config.baseDemoUrl.trim() ||
    config.allInOneQrUrl?.trim() ||
    ""
  );
}

/** Unified auto-by-category + per-lead override outreach resolver */
export function resolveLeadOutreach(
  niche: NicheCategory,
  config: OfferSettingsConfig,
  stage: ScriptStageId,
  override?: LeadTemplateOverride
): {
  presetId: ServicePresetId;
  template: string;
  demoBaseUrl: string;
  isOverridden: boolean;
  offerLabel: string;
} {
  const demoBaseUrl = resolveDemoUrlForNiche(niche, config, override);
  const defaultPreset = resolveDefaultOfferForNiche(niche, config);

  if (override && (stage === "initial" || stage === "cold")) {
    if (override.mode === "custom" && override.customTemplate?.trim()) {
      return {
        presetId: override.presetId || defaultPreset,
        template: override.customTemplate,
        demoBaseUrl,
        isOverridden: true,
        offerLabel: "Custom Override",
      };
    }
    if (override.mode === "preset" && override.presetId) {
      const requestedPreset =
        niche !== "hospitality" &&
        (override.presetId === "hospitality_bundle" || override.presetId === "menu_redesign")
          ? "smart_qr"
          : override.presetId;
      return {
        presetId: requestedPreset,
        template:
          stage === "cold"
            ? pickNonEmptyTemplate(
                config.categoryColdTemplates?.[niche],
                DEFAULT_OFFER_CONFIG.categoryColdTemplates[niche]
              )
            : resolveOfferTemplate(requestedPreset, niche, config),
        demoBaseUrl,
        isOverridden: true,
        offerLabel: SERVICE_PRESET_LABELS[requestedPreset],
      };
    }
  }

  if (stage === "followup_48h" || stage === "followup_5d") {
    return {
      presetId: defaultPreset,
      template: pickNonEmptyTemplate(
        config.followUpTemplates?.[stage],
        DEFAULT_OFFER_CONFIG.followUpTemplates[stage]
      ),
      demoBaseUrl,
      isOverridden: Boolean(override),
      offerLabel: SERVICE_PRESET_LABELS[defaultPreset],
    };
  }

  if (stage === "cold") {
    return {
      presetId: defaultPreset,
      template: pickNonEmptyTemplate(
        config.categoryColdTemplates?.[niche],
        DEFAULT_OFFER_CONFIG.categoryColdTemplates[niche]
      ),
      demoBaseUrl,
      isOverridden: false,
      offerLabel:
        niche === "hospitality"
          ? `${getNicheMeta(niche).shortLabel} Cold`
          : "All-in-One Smart QR Cold",
    };
  }

  const template = resolveOfferTemplate(defaultPreset, niche, config);
  return {
    presetId: defaultPreset,
    template,
    demoBaseUrl,
    isOverridden: false,
    offerLabel:
      defaultPreset === "custom_niche"
        ? getNicheMeta(niche).shortLabel
        : SERVICE_PRESET_LABELS[defaultPreset],
  };
}

export interface BuildOutreachOptions {
  stageOverride?: ScriptStageId;
  city?: string;
  nicheOverride?: NicheCategory;
  templateOverride?: LeadTemplateOverride;
  quoteTotal?: number;
}

export interface BuiltLeadOutreach {
  niche: NicheCategory;
  nicheLabel: string;
  nicheShortLabel: string;
  mode: ScriptStageId;
  modeLabel: string;
  presetId: ServicePresetId;
  isOverridden: boolean;
  isCustomTemplate: boolean;
  indicatorLabel: string;
  demoBaseUrl: string;
  demoUrl: string;
  template: string;
  message: string;
  offerLabel: string;
}

const SCRIPT_STAGE_LABELS: Record<ScriptStageId, string> = {
  initial: "Pitch Message",
  cold: "Cold Message",
  followup_48h: "48h Follow-Up",
  followup_5d: "5d Follow-Up",
};

/**
 * Single source of truth for building outbound WhatsApp / Copy messages across the entire app
 * (Dashboard Queue, Focus Mode, /scrape rows, Pipeline table, and Lead Drawer).
 */
export function buildLeadOutreachMessage(
  lead: Partial<ScrapedLead> & { title: string; phone?: string },
  config: OfferSettingsConfig,
  options?: BuildOutreachOptions
): BuiltLeadOutreach {
  const niche =
    options?.nicheOverride ?? classifyNiche(lead.category, lead.title, options?.city);
  const meta = getNicheMeta(niche);
  const mode: ScriptStageId =
    options?.stageOverride ??
    (config.activeCategoryMessageMode === "cold" ? "cold" : "initial");
  const modeLabel = SCRIPT_STAGE_LABELS[mode];

  const resolved = resolveLeadOutreach(niche, config, mode, options?.templateOverride);
  const demoUrl = buildLeadDemoLink(
    resolved.demoBaseUrl,
    niche,
    lead.title,
    options?.city || "",
    meta.label
  );

  let isCustomTemplate = resolved.isOverridden;
  if (!resolved.isOverridden) {
    if (mode === "cold") {
      isCustomTemplate =
        resolved.template.trim() !== DEFAULT_OFFER_CONFIG.categoryColdTemplates[niche].trim();
    } else if (mode === "initial") {
      const defaultRef =
        resolved.presetId === "custom_niche"
          ? DEFAULT_OFFER_CONFIG.nicheTemplates[niche]
          : DEFAULT_OFFER_CONFIG.presetTemplates[resolved.presetId];
      isCustomTemplate = resolved.template.trim() !== defaultRef.trim();
    } else {
      isCustomTemplate =
        resolved.template.trim() !== DEFAULT_OFFER_CONFIG.followUpTemplates[mode].trim();
    }
  }

  const indicatorLabel = resolved.isOverridden
    ? `Override • ${meta.shortLabel} • ${modeLabel}`
    : `${isCustomTemplate ? "Custom" : "Default"} • ${meta.shortLabel} • ${modeLabel}`;

  const message = renderPitchMessage(
    resolved.template,
    lead.title,
    options?.city || "",
    lead,
    demoUrl,
    {
      upiId: config.upiId,
      quoteTotal: options?.quoteTotal,
    }
  );

  return {
    niche,
    nicheLabel: meta.label,
    nicheShortLabel: meta.shortLabel,
    mode,
    modeLabel,
    presetId: resolved.presetId,
    isOverridden: resolved.isOverridden,
    isCustomTemplate,
    indicatorLabel,
    demoBaseUrl: resolved.demoBaseUrl,
    demoUrl,
    template: resolved.template,
    message,
    offerLabel: resolved.offerLabel,
  };
}

/**
 * Format outbound demo link for a lead:
 * - Hospitality adds ?name=...&city=...&niche=... personalization
 * - Non-hospitality (All-in-One Smart QR) returns the clean single shared link as-is
 *   without requiring phone/Instagram/per-lead query parameters
 */
export function buildLeadDemoLink(
  baseUrl: string,
  niche: NicheCategory,
  businessName: string,
  city: string,
  nicheLabel: string
): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) return "";
  if (niche !== "hospitality") return trimmed;
  return buildPersonalizedDemoUrl(trimmed, businessName, city, nicheLabel);
}

/** Build personalized preview link from baseDemoUrl */
export function buildPersonalizedDemoUrl(
  baseUrl: string,
  businessName: string,
  city: string,
  nicheLabel: string
): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) return "";
  const sep = trimmed.includes("?") ? "&" : "?";
  const params = new URLSearchParams({
    name: businessName.trim(),
    city: city.trim() || "Local",
    niche: nicheLabel.trim(),
  });
  return `${trimmed}${sep}${params.toString()}`;
}

/** Normalize phone digits to a canonical 10-digit tail key (strips +91 / 0 / spaces / punctuation) */
export function normalizePhoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/** Cross-scrape duplicate blocker against both active scraped leads and synced CRM leads */
export function deduplicateScrapedLeads(
  incoming: ScrapedLead[],
  existingLeads: ScrapedLead[],
  existingCrm: CRMLead[]
): { added: ScrapedLead[]; skippedCount: number } {
  const seenKeys = new Set<string>();
  const register = (p?: string) => {
    const k = p ? normalizePhoneKey(p) : "";
    if (k) seenKeys.add(k);
  };
  existingLeads.forEach((l) => {
    register(l.whatsappPhone);
    register(l.phone);
  });
  existingCrm.forEach((c) => {
    register(c.contact);
    register(c._whatsappPhone);
  });

  const added: ScrapedLead[] = [];
  let skippedCount = 0;

  for (const lead of incoming) {
    const k = normalizePhoneKey(lead.whatsappPhone || lead.phone);
    if (k && seenKeys.has(k)) {
      skippedCount++;
      continue;
    }
    if (k) seenKeys.add(k);
    added.push(lead);
  }

  return { added, skippedCount };
}

/** Compute Google Maps Opportunity Score & gap badges */
export function computeOpportunity(lead: ScrapedLead): {
  needsReviewQr: boolean;
  needsDigitalHub: boolean;
  score: number;
} {
  const lowRating = typeof lead.rating === "number" && lead.rating < 4.2;
  const lowReviews = typeof lead.reviewsCount === "number" && lead.reviewsCount < 50;
  const needsReviewQr = lowRating || lowReviews;

  const socialOnlyRegex =
    /instagram\.com|facebook\.com|fb\.com|linktr\.ee|wa\.me|whatsapp\.com/i;
  const needsDigitalHub = !lead.website || socialOnlyRegex.test(lead.website);

  let score = 0;
  if (needsReviewQr) score += 2;
  if (typeof lead.reviewsCount === "number" && lead.reviewsCount < 15) score += 1;
  if (needsDigitalHub) score += 2;

  return { needsReviewQr, needsDigitalHub, score };
}

/** 48-hour follow-up radar check (pure w.r.t. nowMs) */
export function isFollowUpDue(
  crm: CRMLead | undefined,
  nowMs: number,
  thresholdHours = 48
): boolean {
  if (!crm || !crm.msg_sent || crm.replied || !crm.msg_sent_at || nowMs <= 0) {
    return false;
  }
  const sentMs = new Date(crm.msg_sent_at).getTime();
  if (!Number.isFinite(sentMs)) return false;
  return nowMs - sentMs >= thresholdHours * 60 * 60 * 1000;
}

/** Build formatted itemized WhatsApp quote with UPI details */
export function buildQuoteMessage(
  businessName: string,
  services: QuoteServiceItem[],
  upiId: string
): { message: string; total: number; summary: string } {
  const total = services.reduce((acc, s) => acc + s.price, 0);
  const lines = services.map(
    (s) => `• ${s.label}: ₹${s.price.toLocaleString("en-IN")}`
  );
  const summary = services.map((s) => s.label).join(" + ");
  const paymentLine = upiId.trim()
    ? `\nUPI / Payment Link: ${upiId.trim()}\n(Share screenshot once paid and we'll start right away!)`
    : "\nReply YES to lock this in and we'll share payment details to begin today!";

  const message = `Hi ${businessName.trim()} team! Here's your customized quote:\n\n${lines.join(
    "\n"
  )}\n\nTotal Investment: ₹${total.toLocaleString("en-IN")}${paymentLine}`;

  return { message, total, summary };
}

/** Parse logged quote amount from notes (e.g. [Quote: ₹2,199 · ...]) */
export function parseQuoteAmountFromNotes(notes?: string): number {
  if (!notes) return 0;
  const match = notes.match(/\[Quote:\s*₹?([\d,]+)/i);
  if (!match) return 0;
  const parsed = parseInt(match[1].replace(/,/g, ""), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Cleanly upsert metadata bracket tags (e.g. [Offer: ...], [Call: ...], [Quote: ...]) inside notes */
export function upsertNoteTag(
  existingNotes: string,
  tagName: string,
  tagValue: string
): string {
  const tagRegex = new RegExp(`(?:\\s*·\\s*)?\\[${tagName}:[^\\]]*\\](?:\\s*·\\s*)?`, "gi");
  const cleaned = existingNotes
    .replace(tagRegex, " · ")
    .replace(/^(?:\s*·\s*)+|(?:\s*·\s*)+$/g, "")
    .trim();
  const newTag = `[${tagName}: ${tagValue}]`;
  return cleaned ? `${cleaned} · ${newTag}` : newTag;
}

export interface CityStat {
  city: string;
  total: number;
  sent: number;
  replied: number;
  delivered: number;
  replyRate: number;
  winRate: number;
  revenue: number;
}

export interface ServiceStat {
  name: string;
  sent: number;
  replied: number;
  delivered: number;
  winRate: number;
  revenue: number;
}

export function computeWinRateAnalytics(crmLeads: CRMLead[]): {
  totalRevenueWon: number;
  activePipelineRevenue: number;
  wonCount: number;
  activeCount: number;
  cityStats: CityStat[];
  serviceStats: ServiceStat[];
} {
  let totalRevenueWon = 0;
  let activePipelineRevenue = 0;
  let wonCount = 0;
  let activeCount = 0;

  const cityMap = new Map<
    string,
    { total: number; sent: number; replied: number; delivered: number; revenue: number }
  >();
  const serviceMap = new Map<
    string,
    { sent: number; replied: number; delivered: number; revenue: number }
  >();

  for (const l of crmLeads) {
    const city = (l.city || "Unspecified").trim();
    const quoteVal =
      typeof l.quote_amount === "number" && l.quote_amount > 0
        ? l.quote_amount
        : parseQuoteAmountFromNotes(l.notes);

    if (l.delivered) {
      wonCount++;
      totalRevenueWon += quoteVal;
    } else if (l.in_progress || l.details_received || l.demo_sent) {
      activeCount++;
      activePipelineRevenue += quoteVal;
    }

    const cEntry = cityMap.get(city) || {
      total: 0,
      sent: 0,
      replied: 0,
      delivered: 0,
      revenue: 0,
    };
    cEntry.total++;
    if (l.msg_sent) cEntry.sent++;
    if (l.replied) cEntry.replied++;
    if (l.delivered) {
      cEntry.delivered++;
      cEntry.revenue += quoteVal;
    }
    cityMap.set(city, cEntry);

    const offerMatch = l.notes?.match(/\[Offer:\s*([^\]]+)\]/i);
    const serviceKey = offerMatch ? offerMatch[1].trim() : l.niche || "General";
    const sEntry = serviceMap.get(serviceKey) || {
      sent: 0,
      replied: 0,
      delivered: 0,
      revenue: 0,
    };
    if (l.msg_sent) sEntry.sent++;
    if (l.replied) sEntry.replied++;
    if (l.delivered) {
      sEntry.delivered++;
      sEntry.revenue += quoteVal;
    }
    serviceMap.set(serviceKey, sEntry);
  }

  const cityStats: CityStat[] = Array.from(cityMap.entries())
    .map(([city, v]) => ({
      city,
      ...v,
      replyRate: v.sent > 0 ? Math.round((v.replied / v.sent) * 100) : 0,
      winRate: v.sent > 0 ? Math.round((v.delivered / v.sent) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  const serviceStats: ServiceStat[] = Array.from(serviceMap.entries())
    .map(([name, v]) => ({
      name,
      ...v,
      winRate: v.sent > 0 ? Math.round((v.delivered / v.sent) * 100) : 0,
    }))
    .sort((a, b) => b.sent - a.sent);

  return {
    totalRevenueWon,
    activePipelineRevenue,
    wonCount,
    activeCount,
    cityStats,
    serviceStats,
  };
}
