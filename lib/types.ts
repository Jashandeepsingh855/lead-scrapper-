import type { ScrapeErrorCategory } from "./apify";

export interface ScrapedLead {
  id: string;
  title: string;
  phone: string;
  whatsappPhone: string;
  address?: string;
  category?: string;
  rating?: number;
  reviewsCount?: number;
  website?: string;
  googleMapsUrl?: string;
}

export type ScrapeWebsiteFilter = "allPlaces" | "withoutWebsite" | "withWebsite";

export type ScrapeMinStars =
  | "any"
  | "two"
  | "twoAndHalf"
  | "three"
  | "threeAndHalf"
  | "four"
  | "fourAndHalf";

export interface ScrapeRequestBody {
  searchQuery: string;
  maxResults: number;
  customApiTokens?: string[];
  jobId?: string;
  forceFresh?: boolean;
  maxCostUsd?: number;
  websiteFilter?: ScrapeWebsiteFilter;
  minStars?: ScrapeMinStars;
  minReviews?: number;
}

export interface KeyPoolInfo {
  index: number;
  maskedToken: string;
  isEnv: boolean;
  status?: "valid" | "invalid" | "exhausted" | "rate_limited" | "unknown";
  username?: string;
  monthlyUsageUsd?: number;
  maxMonthlyUsageUsd?: number;
}

export interface ScrapeResponseBody {
  leads: ScrapedLead[];
  totalRaw: number;
  filteredOut: number;
  error?: string;
  errorCategory?: ScrapeErrorCategory;
  jobId?: string;
  runId?: string;
  datasetId?: string;
  partial?: boolean;
  reusedCachedResult?: boolean;
  estimatedCostUsd?: number;
  actualUsageUsd?: number | null;
  nextOffset?: number;
  warning?: string;
  activeKeyIndex?: number;
  activeKeyMasked?: string;
  totalKeysConfigured?: number;
  keyRotated?: boolean;
  rotationMessage?: string;
}

export type VcfPlatform = "apple" | "android";
