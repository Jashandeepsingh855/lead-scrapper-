"use client";

import React from "react";
import {
  Key,
  RefreshCw,
  Smartphone,
  Trash2,
  X,
} from "lucide-react";
import type { ApifyKeyStatus, ApifyKeySummary } from "@/lib/apify";

interface KeyPoolModalProps {
  open: boolean;
  onClose: () => void;
  keyInputText: string;
  setKeyInputText: (v: string) => void;
  isValidatingKey: boolean;
  keyValidationStatus: string | null;
  customKeys: string[];
  onAddSingleKey: () => void;
  onRemoveCustomKey: (idx: number) => void;
  keySummaries?: ApifyKeySummary[];
  isRefreshingKeys?: boolean;
  onRefreshKeys?: () => void;
}

const KEY_STATUS_META: Record<
  ApifyKeyStatus,
  { label: string; dot: string; badge: string }
> = {
  active: {
    label: "Active",
    dot: "bg-emerald-500",
    badge: "bg-emerald-50 text-emerald-700",
  },
  low_balance: {
    label: "Low Balance",
    dot: "bg-amber-500",
    badge: "bg-amber-50 text-amber-800",
  },
  exhausted: {
    label: "Exhausted",
    dot: "bg-rose-500",
    badge: "bg-rose-50 text-rose-700",
  },
  invalid_token: {
    label: "Invalid Token",
    dot: "bg-rose-600",
    badge: "bg-rose-50 text-rose-800",
  },
  rate_limited: {
    label: "Rate Limited",
    dot: "bg-orange-500",
    badge: "bg-orange-50 text-orange-800",
  },
  temporarily_unavailable: {
    label: "Unavailable",
    dot: "bg-slate-400",
    badge: "bg-slate-100 text-slate-700",
  },
  unverified: {
    label: "Unverified",
    dot: "bg-slate-400",
    badge: "bg-slate-100 text-slate-600",
  },
};

function formatUsd(val: number | null): string {
  if (val == null || !Number.isFinite(val)) return "—";
  return `$${val.toFixed(val > 0 && val < 0.01 ? 4 : 2)}`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatShortTime(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

export function KeyPoolModal({
  open,
  onClose,
  keyInputText,
  setKeyInputText,
  isValidatingKey,
  keyValidationStatus,
  customKeys,
  onAddSingleKey,
  onRemoveCustomKey,
  keySummaries = [],
  isRefreshingKeys = false,
  onRefreshKeys,
}: KeyPoolModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#18191C]/60 p-4 backdrop-blur-[3px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        data-lenis-prevent
        className="relative z-10 max-h-[90dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-[22px] bg-white p-4 shadow-2xl sm:rounded-[28px] sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-[#EEF0F4] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#18191C] text-[#F7F3E8]">
              <Key className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#18191C]">Apify Free Keys Pool</h3>
              <p className="text-xs text-slate-500">Automatic multi-account failover &amp; rotation</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Key Pool modal"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F4F5F7] text-[#18191C] hover:bg-[#E5E7EB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-[#FAF4E6] p-3.5 text-xs leading-relaxed text-[#78350F]">
          <strong>Auto-Failover:</strong> When a free Apify key hits its monthly credit limit or rate cap, LeadFlow automatically rotates to the next key in this pool without stopping your crawl.
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isValidatingKey && keyInputText.trim()) {
              onAddSingleKey();
            }
          }}
          className="space-y-2"
        >
          <label htmlFor="apify-key-input" className="text-xs font-semibold text-[#18191C]">
            Add Apify API Token
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="apify-key-input"
              type="text"
              value={keyInputText}
              onChange={(e) => setKeyInputText(e.target.value)}
              placeholder="apify_api_xxxxxxxxxxxxxxxxxxxxxxxx"
              className="flex-1 rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2 font-mono text-base text-[#18191C] outline-none focus:border-[#18191C] focus:bg-white sm:text-xs"
            />
            <button
              type="submit"
              disabled={isValidatingKey || !keyInputText.trim()}
              className="cursor-pointer rounded-full bg-[#18191C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A2C32] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isValidatingKey ? "Checking..." : "Verify & Add"}
            </button>
          </div>
          {keyValidationStatus && (
            <p
              className={`text-xs font-medium ${
                keyValidationStatus.toLowerCase().includes("invalid") ||
                keyValidationStatus.toLowerCase().includes("failed")
                  ? "text-rose-600"
                  : "text-emerald-700"
              }`}
            >
              {keyValidationStatus}
            </p>
          )}
        </form>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#18191C]">
              Active Pool ({keySummaries.length || customKeys.length} verified / {customKeys.length} browser keys)
            </span>
            {onRefreshKeys && (
              <button
                type="button"
                onClick={onRefreshKeys}
                disabled={isRefreshingKeys}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F4F5F7] px-2.5 py-1 text-[11px] font-semibold text-[#18191C] hover:bg-[#E5E7EB] disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${isRefreshingKeys ? "animate-spin" : ""}`} />
                {isRefreshingKeys ? "Checking..." : "Refresh Balances"}
              </button>
            )}
          </div>
          <div className="max-h-64 space-y-2 overflow-y-auto rounded-2xl bg-[#F8F9FB] p-2.5">
            {keySummaries.length > 0 ? (
              keySummaries.map((item) => {
                const meta = KEY_STATUS_META[item.status] ?? KEY_STATUS_META.unverified;
                const customIdx =
                  item.source === "custom"
                    ? customKeys.findIndex(
                        (ck) =>
                          `${ck.slice(0, 12)}...${ck.slice(-4)}` === item.maskedToken ||
                          `${ck.slice(0, 4)}...${ck.slice(-3)}` === item.maskedToken
                      )
                    : -1;
                return (
                  <div
                    key={`${item.source}-${item.index}-${item.maskedToken}`}
                    className="rounded-xl border border-[#ECEEF2] bg-white p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dot}`} />
                        <span className="truncate font-mono font-semibold text-[#18191C]">
                          {item.maskedToken}
                        </span>
                        <span className="rounded-full bg-[#F4F5F7] px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          {item.source === "env" ? "Env" : "Browser"}
                        </span>
                        {item.duplicateOf && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Same account as {item.duplicateOf}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${meta.badge}`}>
                          {meta.label}
                        </span>
                        {customIdx >= 0 && (
                          <button
                            type="button"
                            onClick={() => onRemoveCustomKey(customIdx)}
                            className="text-slate-400 hover:text-rose-600"
                            title="Remove key"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600 sm:grid-cols-4">
                      <div>
                        <span className="text-slate-400">Limit: </span>
                        <span className="font-mono font-semibold text-[#18191C]">
                          {formatUsd(item.monthlyLimitUsd)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Used: </span>
                        <span className="font-mono font-semibold text-[#18191C]">
                          {formatUsd(item.monthlyUsageUsd)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Left: </span>
                        <span className="font-mono font-semibold text-[#18191C]">
                          {formatUsd(item.remainingUsd)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Resets: </span>
                        <span className="font-semibold text-[#18191C]">
                          {formatShortDate(item.cycleEndAt)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span>
                        {item.username ? `@${item.username}` : "Account unverified"} • Checked{" "}
                        {formatShortTime(item.lastCheckedAt)}
                      </span>
                      {item.lastError && (
                        <span className="font-medium text-rose-600">{item.lastError}</span>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <>
                <div className="flex items-center justify-between px-3 py-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-slate-400" />
                    <span className="font-mono text-[#18191C]">Primary Key (.env.local)</span>
                  </div>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                    Unverified
                  </span>
                </div>

                {customKeys.map((key, idx) => (
                  <div key={key} className="flex items-center justify-between px-3 py-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-slate-400" />
                      <span className="font-mono text-[#18191C]">
                        Key #{idx + 2}: {key.slice(0, 12)}...{key.slice(-4)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveCustomKey(idx)}
                      className="text-slate-400 hover:text-rose-600"
                      title="Remove key"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#18191C] px-5 py-2 text-xs font-semibold text-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export function AndroidGuideModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#18191C]/60 p-4 backdrop-blur-[3px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div
        data-lenis-prevent
        className="relative z-10 max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-[22px] bg-white p-4 shadow-2xl sm:rounded-[28px] sm:p-6"
      >
        <div className="flex items-center justify-between border-b border-[#EEF0F4] pb-3">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-[#18191C]" />
            <h3 className="text-sm font-bold text-[#18191C]">How to Import Batch Contacts (.vcf)</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F4F5F7] text-[#18191C]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 rounded-2xl bg-[#FAF4E6] p-3 text-xs text-[#78350F]">
          <p className="font-bold">On iPhone / iOS (Batch Import All Contacts):</p>
          <p className="leading-relaxed">
            Tap <strong>Apple .vcf</strong> to open the iOS Share Sheet, then tap <strong>Contacts</strong> (or <strong>Save to Files</strong> → Share → Contacts) and choose <strong>Add All Contacts</strong>.
          </p>
        </div>

        <ol className="space-y-2.5 text-xs text-slate-600">
          {[
            "On Mac: Click Apple .vcf to save directly and open in macOS Contacts.",
            "On Android: Click Android .vcf and open it with Google Contacts or Device Contacts.",
            "Or visit contacts.google.com on desktop and click Import for instant sync.",
          ].map((step, i) => (
            <li key={i} className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#18191C] font-mono text-[11px] font-bold text-white">
                {i + 1}
              </span>
              <span className="leading-relaxed">{step}</span>
            </li>
          ))}
        </ol>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#18191C] px-5 py-2 text-xs font-semibold text-white"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
