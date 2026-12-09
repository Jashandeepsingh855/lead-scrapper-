"use client";

import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Globe,
  IndianRupee,
  Link2,
  MapPin,
  MessageSquare,
  Phone,
  PhoneCall,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Star,
  X,
} from "lucide-react";
import type { ScrapedLead } from "@/lib/types";
import type { CRMCheckField, CRMLead } from "@/lib/crm-types";
import { formatReviewCount } from "@/lib/crm";
import {
  buildTelUrl,
  buildWhatsAppDesktopUrl,
} from "@/lib/whatsapp";
import {
  buildLeadOutreachMessage,
  buildQuoteMessage,
  computeOpportunity,
  getNicheMeta,
  resolveLeadOutreach,
  SERVICE_PRESET_LABELS,
  type LeadTemplateOverride,
  type NicheCategory,
  type OfferSettingsConfig,
  type ScriptStageId,
  type ServicePresetId,
} from "@/lib/offers";

const PIPELINE_STAGES: { key: CRMCheckField; label: string; pastel: string }[] = [
  { key: "msg_sent", label: "Msg Sent", pastel: "bg-[#F1EEFC] text-[#3B2E7E] border-[#DDD6FE]" },
  { key: "replied", label: "Replied", pastel: "bg-[#E9F7EF] text-[#14532D] border-[#BBF7D0]" },
  { key: "demo_sent", label: "Demo Sent", pastel: "bg-[#FAF4E6] text-[#78350F] border-[#FDE68A]" },
  { key: "details_received", label: "Details Recv.", pastel: "bg-[#EFF6FF] text-[#1E3A8A] border-[#BFDBFE]" },
  { key: "in_progress", label: "In Progress", pastel: "bg-[#F4F5F7] text-[#18191C] border-[#D1D5DB]" },
  { key: "delivered", label: "Delivered", pastel: "bg-[#18191C] text-white border-[#18191C]" },
];

const SCRIPT_TABS: { id: ScriptStageId; label: string }[] = [
  { id: "initial", label: "Pitch Message" },
  { id: "cold", label: "Cold Message" },
  { id: "followup_48h", label: "48h Follow-Up" },
  { id: "followup_5d", label: "5d Follow-Up" },
];

interface LeadDrawerProps {
  lead: ScrapedLead | null;
  serialName: string;
  nicheCategory: NicheCategory;
  crmLead?: CRMLead;
  location: string;
  offerConfig: OfferSettingsConfig;
  templateOverride?: LeadTemplateOverride;
  initialOverrideOpen?: boolean;
  defaultScriptStage?: ScriptStageId;
  isStarred: boolean;
  isCalled: boolean;
  isFollowUpDueLead: boolean;
  onToggleStar: (id: string) => void;
  onDirectCall: (lead: ScrapedLead) => void;
  onSetTemplateOverride: (leadId: string, override: LeadTemplateOverride | null) => void;
  onClose: () => void;
  onToggleStage: (lead: ScrapedLead, field: CRMCheckField) => void;
  onSaveNotes: (lead: ScrapedLead, notes: string) => void;
  onSendWhatsApp: (
    lead: ScrapedLead,
    mode: "desktop" | "web",
    customMessage?: string,
    offerLabel?: string
  ) => void;
  onSendQuote: (
    lead: ScrapedLead,
    message: string,
    total: number,
    summary: string
  ) => void;
}

export default function LeadDrawer({
  lead,
  serialName,
  nicheCategory,
  crmLead,
  location,
  offerConfig,
  templateOverride,
  initialOverrideOpen = false,
  defaultScriptStage,
  isStarred,
  isCalled,
  isFollowUpDueLead,
  onToggleStar,
  onDirectCall,
  onSetTemplateOverride,
  onClose,
  onToggleStage,
  onSaveNotes,
  onSendWhatsApp,
  onSendQuote,
}: LeadDrawerProps) {
  const resolvedDefaultStage: ScriptStageId =
    defaultScriptStage ??
    (offerConfig.activeCategoryMessageMode === "cold" ? "cold" : "initial");
  const initialStage: ScriptStageId = isFollowUpDueLead
    ? "followup_48h"
    : resolvedDefaultStage;
  const initialResolved = resolveLeadOutreach(
    nicheCategory,
    offerConfig,
    initialStage,
    templateOverride
  );
  const nicheMeta = getNicheMeta(nicheCategory);

  const getDemoUrl = (override?: LeadTemplateOverride) =>
    lead
      ? buildLeadOutreachMessage(lead, offerConfig, {
          nicheOverride: nicheCategory,
          city: location,
          stageOverride: initialStage,
          templateOverride: override,
        }).demoUrl
      : "";

  const [scriptStage, setScriptStage] = useState<ScriptStageId>(initialStage);
  const [activeOffer, setActiveOffer] = useState<ServicePresetId>(initialResolved.presetId);
  const [showOverridePanel, setShowOverridePanel] = useState<boolean>(
    Boolean(initialOverrideOpen || templateOverride)
  );
  const [customDemoDraft, setCustomDemoDraft] = useState<string>(
    templateOverride?.customDemoUrl || ""
  );

  // Quick Quote & UPI Builder state
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>(() =>
    nicheCategory === "hospitality" ? ["hospitality_bundle"] : ["smart_qr_stand"]
  );

  const chosenServicesForMsg = offerConfig.quoteServices.filter((s) =>
    selectedServiceIds.includes(s.id)
  );
  const quoteTotalForMsg = chosenServicesForMsg.reduce((acc, s) => acc + s.price, 0);

  const buildDraft = (
    stage: ScriptStageId,
    override?: LeadTemplateOverride,
    explicitOffer?: ServicePresetId
  ) => {
    if (!lead) return "";
    const effectiveOverride: LeadTemplateOverride | undefined = explicitOffer
      ? { mode: "preset", presetId: explicitOffer, customDemoUrl: override?.customDemoUrl }
      : override;
    return buildLeadOutreachMessage(lead, offerConfig, {
      nicheOverride: nicheCategory,
      city: location,
      stageOverride: stage,
      templateOverride: effectiveOverride,
      quoteTotal: quoteTotalForMsg,
    }).message;
  };

  const [message, setMessage] = useState(() => buildDraft(initialStage, templateOverride));
  const [notes, setNotes] = useState(() =>
    crmLead?.notes ||
    (lead
      ? [
          lead.address ? `Address: ${lead.address}` : "",
          typeof lead.rating === "number" ? `★ ${lead.rating}` : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "")
  );
  const [copied, setCopied] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);

  const panelRef = useRef<HTMLElement>(null);
  const pitchBoxRef = useRef<HTMLTextAreaElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const activeLeadId = lead?.id ?? null;

  useEffect(() => {
    if (!activeLeadId) return;
    if (panelRef.current) {
      gsap.fromTo(
        panelRef.current,
        { x: 28, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.28, ease: "power3.out", clearProps: "transform" }
      );
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeLeadId]);

  if (!lead) return null;

  const monogram = lead.title.trim().slice(0, 2).toUpperCase() || "LD";
  const telUrl = buildTelUrl(lead.phone, lead.whatsappPhone);
  const opportunity = computeOpportunity(lead);
  const personalizedDemoUrl = getDemoUrl(templateOverride);
  const isOverridden = Boolean(templateOverride);

  const offerChoices: ServicePresetId[] =
    nicheCategory === "hospitality"
      ? ["hospitality_bundle", "menu_redesign", "smart_qr", "custom_niche"]
      : ["smart_qr", "custom_niche"];

  function animatePitchBox() {
    if (pitchBoxRef.current) {
      gsap.fromTo(
        pitchBoxRef.current,
        { y: 4, opacity: 0.65 },
        { y: 0, opacity: 1, duration: 0.2, ease: "power2.out", clearProps: "transform" }
      );
    }
  }

  function handleSelectScriptStage(stage: ScriptStageId) {
    setScriptStage(stage);
    setMessage(buildDraft(stage, templateOverride));
    animatePitchBox();
  }

  function handleOverridePreset(offerId: ServicePresetId) {
    if (!lead) return;
    const nextStage: ScriptStageId = scriptStage === "cold" ? "cold" : "initial";
    const nextOverride: LeadTemplateOverride = {
      mode: "preset",
      presetId: offerId,
      customDemoUrl: customDemoDraft.trim() || undefined,
    };
    setScriptStage(nextStage);
    setActiveOffer(offerId);
    onSetTemplateOverride(lead.id, nextOverride);
    setMessage(buildDraft(nextStage, nextOverride));
    animatePitchBox();
  }

  function handleSaveCustomOverride(nextText?: string, nextDemoUrl?: string) {
    if (!lead) return;
    const demoVal = (nextDemoUrl ?? customDemoDraft).trim();
    const nextOverride: LeadTemplateOverride = {
      mode: "custom",
      presetId: activeOffer,
      customTemplate: nextText ?? message,
      customDemoUrl: demoVal || undefined,
    };
    onSetTemplateOverride(lead.id, nextOverride);
  }

  function handleResetToAuto() {
    if (!lead) return;
    onSetTemplateOverride(lead.id, null);
    setCustomDemoDraft("");
    setShowOverridePanel(false);
    const resetStage: ScriptStageId = scriptStage === "cold" ? "cold" : "initial";
    const autoResolved = resolveLeadOutreach(nicheCategory, offerConfig, resetStage, undefined);
    setScriptStage(resetStage);
    setActiveOffer(autoResolved.presetId);
    setMessage(buildDraft(resetStage, undefined));
    animatePitchBox();
  }

  function handleInsertDemoLink() {
    if (!lead) return;
    const link =
      personalizedDemoUrl ||
      (nicheCategory === "hospitality"
        ? `https://yourdomain.com/demo?name=${encodeURIComponent(lead.title)}&city=${encodeURIComponent(
            location || "Local"
          )}&niche=${encodeURIComponent(nicheMeta.label)}`
        : "https://yourdomain.com/smart-qr");
    setMessage((prev) => (prev.includes(link) ? prev : `${prev.trim()}\n\nLive Demo Preview: ${link}`));
    animatePitchBox();
  }

  async function handleCopy() {
    if (!lead) return;
    try {
      await navigator.clipboard.writeText(lead.phone);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  function handleNotesCommit() {
    if (!lead) return;
    onSaveNotes(lead, notes);
    setNotesSaved(true);
    setTimeout(() => setNotesSaved(false), 1800);
  }

  const chosenServices = offerConfig.quoteServices.filter((s) =>
    selectedServiceIds.includes(s.id)
  );
  const quotePreview = buildQuoteMessage(lead.title, chosenServices, offerConfig.upiId);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#18191C]/50 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        ref={panelRef}
        data-lenis-prevent
        className="relative z-10 flex h-[100dvh] w-full max-w-lg flex-col overflow-y-auto bg-white p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-l-[28px] sm:p-7"
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#EEF0F4] pb-4 sm:gap-4 sm:pb-5">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#18191C] font-mono text-sm font-bold text-[#F7F3E8]">
              {monogram}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-lg font-bold tracking-tight text-[#18191C]">
                  {lead.title}
                </h3>
                <button
                  type="button"
                  onClick={() => onToggleStar(lead.id)}
                  className="shrink-0 rounded-full p-1 text-slate-400 transition hover:bg-[#F4F5F7] hover:text-amber-500"
                  title={isStarred ? "Remove favorite" : "Star lead"}
                >
                  <Star
                    className={`h-4 w-4 ${isStarred ? "fill-amber-400 text-amber-400" : ""}`}
                  />
                </button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${nicheMeta.badgeClass}`}
                >
                  {nicheMeta.label}
                </span>
                {isFollowUpDueLead && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                    Follow-up Due
                  </span>
                )}
                {opportunity.needsReviewQr && (
                  <span className="rounded-full bg-[#FAF4E6] px-2 py-0.5 text-[10px] font-bold text-[#78350F]">
                    Needs Review QR
                  </span>
                )}
                {opportunity.needsDigitalHub && (
                  <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-bold text-[#1E3A8A]">
                    Needs Digital Hub
                  </span>
                )}
              </div>
              <p className="mt-1 truncate text-[11px] font-medium text-slate-400">{serialName}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#F4F5F7] text-[#18191C] transition hover:bg-[#E5E7EB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Contact & Meta Card */}
        <div className="mt-5 space-y-2.5 rounded-3xl bg-[#F3F7FC] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-sm font-semibold tabular-nums text-[#18191C]">
              <Phone className="h-3.5 w-3.5 text-slate-500" />
              <span>{lead.phone}</span>
              <button
                type="button"
                onClick={handleCopy}
                className="rounded-full bg-white p-1.5 text-slate-500 shadow-xs transition hover:text-[#18191C]"
                title="Copy phone number"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {typeof lead.rating === "number" && (() => {
                const rev = formatReviewCount(lead.reviewsCount);
                return (
                  <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-white px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-[#18191C]">
                    <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                    {lead.rating.toFixed(1)}
                    {rev && <span className="text-slate-400">({rev})</span>}
                  </span>
                );
              })()}
              {lead.googleMapsUrl && (
                <a
                  href={lead.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-[#18191C] px-2.5 py-1 text-[11px] font-medium text-white transition hover:opacity-90"
                >
                  Maps <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          {(lead.address || lead.category) && (
            <div className="flex flex-wrap items-start gap-2 text-xs text-slate-600">
              {lead.category && (
                <span className="rounded-full bg-white px-2.5 py-0.5 font-medium text-[#18191C]">
                  {lead.category}
                </span>
              )}
              {lead.address && (
                <span className="flex items-start gap-1 leading-relaxed">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {lead.address}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Pipeline Stage Toggles (Syncs to Supabase) */}
        <div className="mt-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Pipeline Stages (Supabase Sync)
            </span>
            {crmLead?.last_updated && (
              <span className="text-[11px] text-slate-400">Auto-syncs live</span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {PIPELINE_STAGES.map((stage) => {
              const active = Boolean(crmLead?.[stage.key]);
              return (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => onToggleStage(lead, stage.key)}
                  className={`flex cursor-pointer items-center justify-between rounded-2xl border px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98] ${
                    active
                      ? stage.pastel
                      : "border-[#E5E7EB] bg-white text-slate-500 hover:border-[#18191C]/30 hover:text-[#18191C]"
                  }`}
                >
                  <span>{stage.label}</span>
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full ${
                      active ? "bg-[#18191C] text-white" : "bg-[#F4F5F7] text-transparent"
                    }`}
                  >
                    <Check className="h-2.5 w-2.5" />
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Notes Editor */}
        <div className="mt-5 space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="drawer-notes"
              className="text-xs font-bold uppercase tracking-wider text-slate-400"
            >
              Lead Notes
            </label>
            {notesSaved && (
              <span className="rounded-full bg-[#E9F7EF] px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                Saved to Supabase ✓
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              id="drawer-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={handleNotesCommit}
              placeholder="Add address, owner name, or follow-up note..."
              className="flex-1 rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 text-base text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
            />
            <button
              type="button"
              onClick={handleNotesCommit}
              className="cursor-pointer rounded-2xl bg-[#F4F5F7] px-3.5 py-2 text-xs font-semibold text-[#18191C] transition hover:bg-[#E5E7EB]"
            >
              Save
            </button>
          </div>
        </div>

        {/* Auto-Selected Outreach Script + Per-Lead Override Controls */}
        <div className="mt-5 flex-1 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor="drawer-pitch"
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400"
              >
                <MessageSquare className="h-3.5 w-3.5 text-[#18191C]" />
                Outreach Script
              </label>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  isOverridden
                    ? "bg-[#FAF4E6] text-[#78350F] ring-1 ring-[#F2E6CA]"
                    : "bg-[#E9F7EF] text-[#14532D]"
                }`}
              >
                {
                  buildLeadOutreachMessage(lead, offerConfig, {
                    nicheOverride: nicheCategory,
                    city: location,
                    stageOverride: scriptStage,
                    templateOverride,
                  }).indicatorLabel
                }
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowOverridePanel((v) => !v)}
                className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  showOverridePanel || isOverridden
                    ? "bg-[#18191C] text-white"
                    : "bg-[#F4F5F7] text-[#18191C] hover:bg-[#E5E7EB]"
                }`}
              >
                <SlidersHorizontal className="h-3 w-3" />
                Override Template
              </button>
              {isOverridden && (
                <button
                  type="button"
                  onClick={handleResetToAuto}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F4F5F7] px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-[#E5E7EB] hover:text-[#18191C]"
                  title="Reset back to Auto (By Category)"
                >
                  <RotateCcw className="h-3 w-3" /> Auto
                </button>
              )}
            </div>
          </div>

          {/* Pitch / Cold Message / 48h Follow-Up / 5d Follow-Up Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#F4F5F7] p-1 sm:flex">
            {SCRIPT_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectScriptStage(tab.id)}
                className={`flex-1 cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-bold transition ${
                  scriptStage === tab.id
                    ? "bg-white text-[#18191C] shadow-xs"
                    : "text-slate-500 hover:text-[#18191C]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Per-Lead Override Panel (Hidden unless Override Template is clicked or active) */}
          {showOverridePanel && (
            <div className="space-y-2.5 rounded-2xl border border-[#F2E6CA] bg-[#FAF4E6]/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#78350F]">
                  Single-Lead Template Override (doesn&apos;t change global rules)
                </span>
                {isOverridden && (
                  <button
                    type="button"
                    onClick={handleResetToAuto}
                    className="cursor-pointer rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#18191C] shadow-xs hover:bg-[#F4F5F7]"
                  >
                    Reset to Auto (By Category)
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {offerChoices.map((id) => {
                  const selected = isOverridden && templateOverride?.mode === "preset" && activeOffer === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleOverridePreset(id)}
                      className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                        selected
                          ? "bg-[#18191C] text-white shadow-xs"
                          : "bg-white text-slate-600 hover:text-[#18191C]"
                      }`}
                    >
                      {SERVICE_PRESET_LABELS[id]}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={customDemoDraft}
                  onChange={(e) => setCustomDemoDraft(e.target.value)}
                  placeholder="Optional override demo URL for this lead only..."
                  className="flex-1 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-base text-[#18191C] placeholder-slate-400 outline-none focus:border-[#18191C] sm:text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    handleSaveCustomOverride(message, customDemoDraft);
                    setMessage(
                      buildDraft(scriptStage, {
                        mode: "custom",
                        presetId: activeOffer,
                        customTemplate: message,
                        customDemoUrl: customDemoDraft.trim() || undefined,
                      })
                    );
                  }}
                  className="cursor-pointer rounded-xl bg-[#18191C] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#2A2C32]"
                >
                  Save Lead Override
                </button>
              </div>
            </div>
          )}

          {/* Quick Demo Link Insert Pill */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="truncate text-[11px] font-medium text-slate-400">
              {personalizedDemoUrl
                ? `Demo URL: ${personalizedDemoUrl}`
                : "Set Category Demo URL in Offer Settings"}
            </span>
            <button
              type="button"
              onClick={handleInsertDemoLink}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#EFF6FF] px-3 py-1 text-[11px] font-bold text-[#1E3A8A] transition hover:bg-[#DBEAFE]"
              title={personalizedDemoUrl || "Set Demo URL in Offers Settings"}
            >
              <Link2 className="h-3 w-3" /> Insert Demo Link
            </button>
          </div>

          <textarea
            ref={pitchBoxRef}
            id="drawer-pitch"
            rows={5}
            value={message}
            onChange={(e) => {
              const nextVal = e.target.value;
              setMessage(nextVal);
              if (showOverridePanel || isOverridden) {
                handleSaveCustomOverride(nextVal, customDemoDraft);
              }
            }}
            className="w-full resize-none rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] p-3.5 text-base leading-relaxed text-[#18191C] outline-none transition focus:border-[#18191C] focus:bg-white sm:text-sm"
          />
        </div>

        {/* Instant Quote & UPI Payment Builder Accordion */}
        <div className="mt-4 rounded-3xl border border-[#E3DDFB] bg-[#F1EEFC]/60 p-3.5">
          <button
            type="button"
            onClick={() => setQuoteOpen((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between text-left"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#18191C] text-white">
                <IndianRupee className="h-3.5 w-3.5" />
              </span>
              <div>
                <p className="text-xs font-bold text-[#18191C]">Quick Quote &amp; UPI Builder</p>
                <p className="text-[10px] font-medium text-slate-500">
                  {chosenServices.length > 0
                    ? `Selected Total: ₹${quotePreview.total.toLocaleString("en-IN")}`
                    : "Select services to generate WhatsApp quote"}
                </p>
              </div>
            </div>
            {quoteOpen ? (
              <ChevronUp className="h-4 w-4 text-slate-600" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-600" />
            )}
          </button>

          {quoteOpen && (
            <div className="mt-3 space-y-3 border-t border-[#DDD6FE] pt-3">
              <div className="flex flex-wrap gap-1.5">
                {offerConfig.quoteServices.map((srv) => {
                  const selected = selectedServiceIds.includes(srv.id);
                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() =>
                        setSelectedServiceIds((prev) =>
                          prev.includes(srv.id)
                            ? prev.filter((x) => x !== srv.id)
                            : [...prev, srv.id]
                        )
                      }
                      className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                        selected
                          ? "bg-[#18191C] text-white"
                          : "bg-white text-slate-600 hover:text-[#18191C]"
                      }`}
                    >
                      {srv.label} (₹{srv.price.toLocaleString("en-IN")})
                    </button>
                  );
                })}
              </div>

              <div className="rounded-2xl bg-white p-3 text-[11px] whitespace-pre-line text-slate-700 leading-relaxed">
                {chosenServices.length > 0
                  ? quotePreview.message
                  : "Pick one or more service chips above."}
              </div>

              <button
                type="button"
                disabled={chosenServices.length === 0}
                onClick={() =>
                  onSendQuote(
                    lead,
                    quotePreview.message,
                    quotePreview.total,
                    quotePreview.summary
                  )
                }
                className="w-full cursor-pointer rounded-full bg-[#18191C] py-2.5 text-xs font-bold text-white transition hover:bg-[#2A2C32] disabled:opacity-40"
              >
                Generate &amp; Send Quote (₹{quotePreview.total.toLocaleString("en-IN")})
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions: Direct Call + WhatsApp App + wa.me Web */}
        <div className="mt-5 grid grid-cols-1 gap-2.5 border-t border-[#EEF0F4] pt-4 sm:flex sm:flex-row sm:items-center sm:pt-5">
          <a
            href={telUrl}
            onClick={() => onDirectCall(lead)}
            className={`inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold transition active:scale-[0.98] ${
              isCalled
                ? "bg-[#E9F7EF] text-[#14532D] ring-1 ring-[#14532D]/25"
                : "bg-[#F4F5F7] text-[#18191C] hover:bg-[#E5E7EB]"
            }`}
            title={`Call ${lead.phone}`}
          >
            <PhoneCall className="h-3.5 w-3.5" />
            {isCalled ? "Called" : "Call"}
          </a>
          <button
            type="button"
            onClick={() =>
              onSendWhatsApp(
                lead,
                "desktop",
                message,
                scriptStage === "initial"
                  ? SERVICE_PRESET_LABELS[activeOffer]
                  : scriptStage === "cold"
                  ? "Cold Message"
                  : scriptStage === "followup_48h"
                  ? "Follow-Up 48h"
                  : "Follow-Up 5d"
              )
            }
            className="flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#18191C] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2A2C32] active:scale-[0.98]"
          >
            <Send className="h-3.5 w-3.5" />
            WhatsApp ({(offerConfig.whatsappApp || "business") === "business" ? "Business" : "Standard"})
          </button>
          <a
            href={buildWhatsAppDesktopUrl(
              lead.whatsappPhone || lead.phone,
              message,
              offerConfig.whatsappApp || "business"
            )}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.preventDefault();
              onSendWhatsApp(
                lead,
                "web",
                message,
                scriptStage === "initial"
                  ? SERVICE_PRESET_LABELS[activeOffer]
                  : scriptStage === "cold"
                  ? "Cold Message"
                  : scriptStage === "followup_48h"
                  ? "Follow-Up 48h"
                  : "Follow-Up 5d"
              );
            }}
            className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#B8D4F8] px-4 py-2.5 text-xs font-semibold text-[#18191C] transition hover:bg-[#A4C7F5] active:scale-[0.98]"
          >
            <Globe className="h-3.5 w-3.5" />
            wa.me
          </a>
        </div>
      </aside>
    </div>
  );
}
