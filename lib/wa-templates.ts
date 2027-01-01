import { readStorageJson, writeStorageJson } from "./storage";

export interface SimpleWhatsAppTemplate {
  id: string;
  name: string;
  body: string;
  isDefault: boolean;
  updatedAt: string;
}

export const WA_TEMPLATES_STORAGE_KEY = "leadflow_wa_simple_templates_v1";

export const WA_TEMPLATE_VARIABLES = [
  "{{name}}",
  "{{business_name}}",
  "{{category}}",
  "{{city}}",
  "{{phone}}",
  "{{website}}",
] as const;

export const DEFAULT_WA_TEMPLATES: SimpleWhatsAppTemplate[] = [
  {
    id: "tpl-default-qr",
    name: "All-in-One QR Intro",
    body: "Hi {{business_name}}! We build custom All-in-One Smart QR stands for {{category}} businesses in {{city}} (Google Reviews, 1-Tap Call/Save Contact, WhatsApp & Instagram). Would you like a quick preview?",
    isDefault: true,
    updatedAt: "2027-01-01T00:00:00.000Z",
  },
];

export function loadWhatsAppTemplates(): SimpleWhatsAppTemplate[] {
  const saved = readStorageJson<SimpleWhatsAppTemplate[]>(WA_TEMPLATES_STORAGE_KEY, []);
  if (!Array.isArray(saved) || saved.length === 0) {
    return DEFAULT_WA_TEMPLATES;
  }
  const hasDefault = saved.some((t) => t.isDefault);
  return hasDefault
    ? saved
    : saved.map((t, i) => ({ ...t, isDefault: i === 0 }));
}

export function saveWhatsAppTemplates(templates: SimpleWhatsAppTemplate[]): void {
  writeStorageJson(WA_TEMPLATES_STORAGE_KEY, templates);
}

export function getDefaultWhatsAppTemplate(
  templates: SimpleWhatsAppTemplate[]
): SimpleWhatsAppTemplate {
  return templates.find((t) => t.isDefault) ?? templates[0] ?? DEFAULT_WA_TEMPLATES[0];
}

/**
 * Strips trailing branch/city/address suffixes from Google Maps business titles
 * e.g. "V-Mart – Udaipur – Sector 14 - Hiran Magri" -> "V-Mart"
 */
export function cleanShopName(rawName?: string | null, city?: string | null): string {
  const trimmed = (rawName || "").trim();
  if (!trimmed) return "";

  // Split on common Google Maps branch separators: en-dash, em-dash, pipe, or spaced hyphen
  let cleaned = trimmed.split(/\s+[–—|]\s+|\s+-\s+/)[0]?.trim() || trimmed;

  // Also strip trailing ", <city>" if city matches
  const cleanCity = (city || "").trim();
  if (cleanCity) {
    const escaped = cleanCity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    cleaned = cleaned.replace(new RegExp(`,\\s*${escaped}.*$`, "i"), "").trim();
  }

  return cleaned || trimmed;
}

export function renderWhatsAppTemplate(
  body: string,
  values: {
    name?: string;
    business_name?: string;
    category?: string;
    city?: string;
    phone?: string;
    website?: string;
  }
): string {
  const city = (values.city || "your city").trim();
  const shortName = cleanShopName(values.name || values.business_name, values.city);
  const name = shortName || "there";
  const businessName = shortName || "your business";
  const category = (values.category || "local").trim();
  const phone = (values.phone || "").trim();
  const website = (values.website || "").trim();

  return body
    .replace(/\{\{\s*name\s*\}\}|\{\s*name\s*\}/gi, name)
    .replace(/\{\{\s*business_name\s*\}\}|\{\s*business_name\s*\}/gi, businessName)
    .replace(/\{\{\s*category\s*\}\}|\{\s*category\s*\}/gi, category)
    .replace(/\{\{\s*city\s*\}\}|\{\s*city\s*\}/gi, city)
    .replace(/\{\{\s*phone\s*\}\}|\{\s*phone\s*\}/gi, phone)
    .replace(/\{\{\s*website\s*\}\}|\{\s*website\s*\}/gi, website)
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
