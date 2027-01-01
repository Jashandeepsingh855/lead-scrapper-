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
  const name = (values.name || values.business_name || "there").trim();
  const businessName = (values.business_name || values.name || "your business").trim();
  const category = (values.category || "local").trim();
  const city = (values.city || "your city").trim();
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
