"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Edit3,
  ExternalLink,
  List,
  PhoneCall,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Star,
  Undo2,
} from "lucide-react";
import type { ScrapedLead } from "@/lib/types";
import type { CRMLead } from "@/lib/crm-types";
import { formatReviewCount } from "@/lib/crm";
import {
  buildLeadDemoLink,
  DEFAULT_OFFER_CONFIG,
  getNicheMeta,
  resolveLeadOutreach,
  type LeadTemplateOverride,
  type NicheCategory,
  type OfferSettingsConfig,
} from "@/lib/offers";
import {
  buildTelUrl,
  buildWhatsAppUniversalUrl,
  inspectIndianPhone,
  renderPitchMessage,
} from "@/lib/whatsapp";

interface FocusOutreachCardProps {
  lead: ScrapedLead | null;
  serialNumber?: number;
  niche: NicheCategory;
  city: string;
  crm?: CRMLead;
  offerConfig: OfferSettingsConfig;
  templateOverride?: LeadTemplateOverride;
  pendingTotal: number;
  completedInScope: number;
  scopeTotal: number;
  skippedCount: number;
  sentToday: number;
  copiedToast: boolean;
  canUndo: boolean;
  shortcutsDisabled: boolean;
  isCalled: boolean;
  isStarred: boolean;
  onToggleStar: (id: string) => void;
  onDirectCall: (lead: ScrapedLead) => void;
  onOpenOverride: (lead: ScrapedLead) => void;
  onSkip: (lead: ScrapedLead) => void;
  onCopyPitch: (lead: ScrapedLead, pitchText: string) => void;
  onSendAndMarkSent: (lead: ScrapedLead, pitchText: string, waUrl: string) => void;
  onUndo: () => void;
  onReviewSkipped: () => void;
  onSwitchToList: () => void;
}

export default function FocusOutreachCard({
  lead,
  serialNumber,
  niche,
  city,
  offerConfig,
  templateOverride,
  pendingTotal,
  completedInScope,
  scopeTotal,
  skippedCount,
  sentToday,
  copiedToast,
  canUndo,
  shortcutsDisabled,
  isCalled,
  isStarred,
  onToggleStar,
  onDirectCall,
  onOpenOverride,
  onSkip,
  onCopyPitch,
  onSendAndMarkSent,
  onUndo,
  onReviewSkipped,
  onSwitchToList,
}: FocusOutreachCardProps) {
  const [isEditingPitch, setIsEditingPitch] = useState(false);
  const [editedPitchById, setEditedPitchById] = useState<Record<string, string>>({});
  const [manualMode, setManualMode] = useState<"initial" | "cold" | null>(null);

  const hasCustomPitch =
    (offerConfig.nicheTemplates?.[niche]?.trim() ?? "") !==
    DEFAULT_OFFER_CONFIG.nicheTemplates[niche].trim();
  const hasCustomCold =
    (offerConfig.categoryColdTemplates?.[niche]?.trim() ?? "") !==
    DEFAULT_OFFER_CONFIG.categoryColdTemplates[niche].trim();

  const activeMode: "initial" | "cold" =
    manualMode ??
    (offerConfig.preferCustomNicheTemplate || (hasCustomPitch && !hasCustomCold)
      ? "initial"
      : "cold");

  const nicheMeta = getNicheMeta(niche);
  const resolved = useMemo(
    () => resolveLeadOutreach(niche, offerConfig, activeMode, templateOverride),
    [niche, offerConfig, activeMode, templateOverride]
  );
  const autoPitch = useMemo(() => {
    if (!lead) return "";
    const demoUrl = buildLeadDemoLink(
      resolved.demoBaseUrl,
      niche,
      lead.title,
      city,
      nicheMeta.label
    );
    return renderPitchMessage(resolved.template, lead.title, city, lead, demoUrl, {
      upiId: offerConfig.upiId,
    });
  }, [lead, resolved, niche, city, nicheMeta.label, offerConfig.upiId]);

  const activePitch = lead ? editedPitchById[lead.id] ?? autoPitch : "";
  const phoneInfo = useMemo(
    () =>
      lead
        ? inspectIndianPhone(lead.phone, lead.whatsappPhone)
        : { formatted: "", waDigits: "", isLandline: false },
    [lead]
  );
  const waUrl = lead
    ? buildWhatsAppUniversalUrl(phoneInfo.waDigits || lead.whatsappPhone || lead.phone, activePitch)
    : "";
  const telUrl = lead ? buildTelUrl(lead.phone, lead.whatsappPhone) : "tel:";
  const formattedReviews = lead ? formatReviewCount(lead.reviewsCount) : null;

  const outreachSignal =
    niche === "hospitality" && resolved.presetId !== "smart_qr"
      ? "Menu & Review QR"
      : "All-in-One QR";

  const progressPct =
    scopeTotal > 0 ? Math.min(100, Math.round((completedInScope / scopeTotal) * 100)) : 100;

  useEffect(() => {
    if (!lead || shortcutsDisabled || isEditingPitch) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        onSkip(lead);
      } else if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        onCopyPitch(lead, activePitch);
      } else if (e.key === "Enter") {
        e.preventDefault();
        onSendAndMarkSent(lead, activePitch, waUrl);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lead, shortcutsDisabled, isEditingPitch, activePitch, waUrl, onSkip, onCopyPitch, onSendAndMarkSent]);

  if (!lead) {
    return (
      <div className="rounded-[24px] border border-[#E6E8EC] bg-[#FAFBFB] p-6 text-center sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E9F7EF] text-[#14532D]">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h3 className="mt-3 text-base font-bold text-[#1D1E22]">
          {scopeTotal === 0 ? "No pending leads in this filter" : "Queue complete!"}
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          <span className="font-mono font-bold text-[#1D1E22]">{sentToday}</span> sent today
          {skippedCount > 0 ? ` · ${skippedCount} skipped pending review` : ""}
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {skippedCount > 0 && (
            <button
              type="button"
              onClick={onReviewSkipped}
              className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full bg-[#F7D774] px-4 py-2 text-xs font-bold text-[#1D1E22] transition hover:brightness-95"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Review Skipped Leads ({skippedCount})
            </button>
          )}
          <button
            type="button"
            onClick={onSwitchToList}
            className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-[#1D1E22] hover:bg-[#F3F4F6]"
          >
            <List className="h-3.5 w-3.5" />
            View List
          </button>
          <Link
            href="/scrape"
            prefetch={true}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#1D1E22] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2F3137]"
          >
            <Compass className="h-3.5 w-3.5 text-[#F7D774]" />
            Scrape Fresh Leads
          </Link>
        </div>

        {canUndo && (
          <button
            type="button"
            onClick={onUndo}
            className="mt-4 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#1D1E22]"
          >
            <Undo2 className="h-3.5 w-3.5" /> Undo last action
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Progress Bar & Counter */}
      <div className="space-y-1.5 rounded-2xl bg-[#FAFBFB] px-3.5 py-2.5 ring-1 ring-[#ECEEF2]">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-mono font-bold tabular-nums text-[#1D1E22]">
              Lead 1 of {pendingTotal} pending
            </span>
            {skippedCount > 0 && (
              <button
                type="button"
                onClick={onReviewSkipped}
                className="cursor-pointer rounded-full bg-[#FAF4E6] px-2 py-0.5 text-[10px] font-bold text-[#78350F] hover:brightness-95"
              >
                {skippedCount} skipped · Review
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {canUndo && (
              <button
                type="button"
                onClick={onUndo}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#1D1E22] ring-1 ring-[#E5E7EB] hover:bg-[#F3F4F6]"
              >
                <Undo2 className="h-3 w-3" />
                Undo Last
              </button>
            )}
            <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-400">
              {completedInScope}/{scopeTotal} done
            </span>
          </div>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECEEF2]">
          <div
            className="h-full rounded-full bg-[#1D1E22] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Prominent Single Lead Card */}
      <div className="rounded-[24px] border border-[#E6E8EC] bg-white p-4 shadow-xs sm:p-6">
        {/* Card Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {typeof serialNumber === "number" && (
                <span className="rounded-full bg-[#CEDCEB] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#1D1E22]">
                  #{String(serialNumber).padStart(2, "0")}
                </span>
              )}
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${nicheMeta.badgeClass}`}
              >
                {nicheMeta.shortLabel}
              </span>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                  outreachSignal === "Menu & Review QR"
                    ? "border-[#F2E6CA] bg-[#FFFBEB] text-[#92400E]"
                    : "border-[#E0E7FF] bg-[#EEF2FF] text-[#3730A3]"
                }`}
              >
                {outreachSignal}
              </span>
              {Boolean(templateOverride) && (
                <span className="rounded-full bg-[#F7D774] px-2.5 py-0.5 text-[10px] font-bold text-[#1D1E22]">
                  Overridden
                </span>
              )}
            </div>

            <h3 className="mt-2 text-lg font-extrabold tracking-tight text-[#1D1E22] sm:text-xl">
              {lead.title}
            </h3>

            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
              <span className="font-semibold text-[#1D1E22]">{city || "Local"}</span>
              {lead.category && <span>· {lead.category}</span>}
              {typeof lead.rating === "number" && (
                <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap font-mono font-semibold tabular-nums text-amber-600">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {lead.rating.toFixed(1)}
                  {formattedReviews ? (
                    <span className="text-slate-400">({formattedReviews})</span>
                  ) : null}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenOverride(lead)}
              className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                templateOverride
                  ? "bg-[#F7D774] text-[#1D1E22]"
                  : "bg-[#F3F4F6] text-slate-600 hover:bg-[#E7E9EE] hover:text-[#1D1E22]"
              }`}
              title="Override category pitch or demo URL"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{templateOverride ? "Overridden" : "Override"}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleStar(lead.id)}
              aria-label={isStarred ? "Unstar lead" : "Star lead"}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#F3F4F6] text-slate-400 transition hover:text-amber-500"
            >
              <Star className={`h-4 w-4 ${isStarred ? "fill-amber-400 text-amber-400" : ""}`} />
            </button>
          </div>
        </div>

        {/* Phone & Call Row */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#FAFBFB] px-3.5 py-2.5 ring-1 ring-[#ECEEF2]">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold tabular-nums text-[#1D1E22]">
              {phoneInfo.formatted}
            </span>
            {phoneInfo.isLandline && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                <AlertTriangle className="h-3 w-3" />
                Landline / No WhatsApp
              </span>
            )}
          </div>

          <a
            href={telUrl}
            onClick={() => onDirectCall(lead)}
            className={`inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              isCalled
                ? "bg-[#E9F7EF] text-[#14532D] ring-1 ring-[#14532D]/20"
                : "bg-white text-[#1D1E22] ring-1 ring-[#E5E7EB] hover:bg-[#F3F4F6]"
            }`}
          >
            <PhoneCall className="h-3.5 w-3.5" />
            {isCalled ? "Called" : "Call"}
          </a>
        </div>

        {/* Live Pitch Preview */}
        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Live WhatsApp Pitch ({outreachSignal})
              </span>
              <div
                role="group"
                aria-label="Template message mode"
                className="inline-flex rounded-full bg-[#F3F4F6] p-0.5 text-[10px] font-bold"
              >
                {(
                  [
                    { id: "initial" as const, label: "Pitch" },
                    { id: "cold" as const, label: "Cold" },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      setManualMode(mode.id);
                      setIsEditingPitch(false);
                    }}
                    className={`cursor-pointer rounded-full px-2 py-0.5 transition ${
                      activeMode === mode.id
                        ? "bg-[#1D1E22] text-white"
                        : "text-slate-500 hover:text-[#1D1E22]"
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {editedPitchById[lead.id] !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    setEditedPitchById((prev) => {
                      const next = { ...prev };
                      delete next[lead.id];
                      return next;
                    });
                    setIsEditingPitch(false);
                  }}
                  className="cursor-pointer text-[11px] font-semibold text-rose-600 hover:underline"
                >
                  Reset Text
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsEditingPitch((v) => !v)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F3F4F6] px-2.5 py-1 text-[11px] font-bold text-[#1D1E22] hover:bg-[#E7E9EE]"
              >
                <Edit3 className="h-3 w-3" />
                {isEditingPitch ? "Done Editing" : "Edit Pitch"}
              </button>
            </div>
          </div>

          {isEditingPitch ? (
            <textarea
              rows={5}
              value={activePitch}
              onChange={(e) =>
                setEditedPitchById((prev) => ({ ...prev, [lead.id]: e.target.value }))
              }
              className="w-full rounded-2xl border border-[#1D1E22]/30 bg-white p-3.5 text-base leading-relaxed text-[#1D1E22] outline-none focus:border-[#1D1E22] sm:text-xs"
            />
          ) : (
            <div
              data-lenis-prevent
              className="max-h-40 overflow-y-auto rounded-2xl border border-[#ECEEF2] bg-[#F8F9FB] p-3.5 text-xs leading-relaxed whitespace-pre-wrap text-[#1D1E22]"
            >
              {activePitch}
            </div>
          )}
        </div>

        {/* Three Thumb-Friendly Action Buttons (Sticky bottom bar on mobile, footer on desktop) */}
        <div className="sticky bottom-0 z-20 -mx-4 mt-4 border-t border-[#ECEEF2] bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-md sm:static sm:mx-0 sm:mt-5 sm:bg-transparent sm:p-0 sm:pt-4 sm:backdrop-blur-none">
          <div className="grid grid-cols-4 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              onClick={() => {
                setIsEditingPitch(false);
                onSkip(lead);
              }}
              className="col-span-1 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#F3F4F6] px-3 text-xs font-bold text-[#1D1E22] transition hover:bg-[#E7E9EE] active:scale-[0.98] sm:px-4"
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>Skip</span>
              <kbd className="hidden rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400 md:inline">
                S
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => onCopyPitch(lead, activePitch)}
              className="col-span-1 inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-3 text-xs font-bold text-[#1D1E22] transition hover:bg-[#F3F4F6] active:scale-[0.98] sm:px-4"
            >
              {copiedToast ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span className="hidden xs:inline sm:inline">Copy Pitch</span>
                  <span className="xs:hidden sm:hidden">Copy</span>
                  <kbd className="hidden rounded bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[10px] text-slate-400 md:inline">
                    C
                  </kbd>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setIsEditingPitch(false);
                onSendAndMarkSent(lead, activePitch, waUrl);
              }}
              className="col-span-2 inline-flex min-h-[44px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#1D1E22] px-4 text-xs font-bold text-white shadow-xs transition hover:bg-[#2F3137] active:scale-[0.98]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#F7D774]" />
              <span>Open WhatsApp &amp; Mark Sent</span>
              <kbd className="hidden rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] text-white/80 md:inline">
                Enter
              </kbd>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
