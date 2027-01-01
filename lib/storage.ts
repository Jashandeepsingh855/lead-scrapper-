/**
 * Single source of truth for LeadFlow browser localStorage keys and safe JSON access.
 */
export const STORAGE_KEYS = {
  leads: "leadflow_crm_leads",
  callLeads: "leadflow_call_leads",
  apifyKeys: "leadflow_apify_keys",
  lastQuery: "leadflow_last_query",
  recentSearches: "leadflow_recent_searches",
  pitchTemplate: "leadflow_pitch_template",
  templateOverrides: "leadflow_template_overrides_v1",
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

export function readStorageJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStorageJson<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota/storage errors in private browsing modes
  }
}

export function removeStorageKey(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors
  }
}
