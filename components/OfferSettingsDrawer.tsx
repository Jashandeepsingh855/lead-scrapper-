"use client";

import React, { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import {
  Check,
  Clock,
  IndianRupee,
  Layers,
  Link2,
  QrCode,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import {
  DEFAULT_OFFER_CONFIG,
  NICHE_CATEGORIES,
  type NicheCategory,
  type OfferSettingsConfig,
} from "@/lib/offers";

interface OfferSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  config: OfferSettingsConfig;
  onChange: (next: OfferSettingsConfig) => void;
  dailyLimit?: number;
  batchSize?: number;
  onBatchSettingsChange?: (dailyLimit: number, batchSize: number) => void;
}

type PresetTab =
  | "hospitality_bundle"
  | "menu_redesign"
  | "smart_qr"
  | "custom_niche"
  | "followups";

const PRESET_TABS: { id: PresetTab; title: string; subtitle: string; badge: string; bg: string }[] = [
  {
    id: "hospitality_bundle",
    title: "Combined Hospitality Bundle",
    subtitle: "Menu Redesign + Web QR Menu + Smart QR Stand",
    badge: "Cafés Default",
    bg: "bg-[#FAF4E6]",
  },
  {
    id: "menu_redesign",
    title: "Menu Redesign + QR Only",
    subtitle: "Upgrade paper/PDF menus into interactive menus",
    badge: "Cafés & Food",
    bg: "bg-[#F1EEFC]",
  },
  {
    id: "smart_qr",
    title: "All-in-One Smart QR Stand",
    subtitle: "Google Review + Contact Save + WhatsApp + IG",
    badge: "All Businesses",
    bg: "bg-[#EFF6FF]",
  },
  {
    id: "custom_niche",
    title: "Category Pitch, Cold & Demo",
    subtitle: "Auto-matched pitch, cold message & demo URL per category",
    badge: "Auto Rules",
    bg: "bg-[#E9F7EF]",
  },
];

export default function OfferSettingsDrawer({
  open,
  onClose,
  config,
  onChange,
  dailyLimit = 20,
  batchSize = 5,
  onBatchSettingsChange,
}: OfferSettingsDrawerProps) {
  const [activePreset, setActivePreset] = useState<PresetTab>("custom_niche");
  const [activeNicheTab, setActiveNicheTab] = useState<NicheCategory>("hospitality");
  const [activeFollowupTab, setActiveFollowupTab] = useState<"followup_48h" | "followup_5d">(
    "followup_48h"
  );
  const [nicheMsgKind, setNicheMsgKind] = useState<"pitch" | "cold">("pitch");
  const [dailyLimitDraft, setDailyLimitDraft] = useState<string>(() => String(dailyLimit));
  const [batchSizeDraft, setBatchSizeDraft] = useState<string>(() => String(batchSize));
  const [resetDone, setResetDone] = useState(false);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open || !panelRef.current) return;
    gsap.fromTo(
      panelRef.current,
      { x: 28, opacity: 0 },
      { x: 0, opacity: 1, duration: 0.28, ease: "power3.out", clearProps: "transform" }
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function insertToken(token: string) {
    if (activePreset === "followups") {
      const current = config.followUpTemplates[activeFollowupTab];
      if (current.includes(token)) return;
      onChange({
        ...config,
        followUpTemplates: {
          ...config.followUpTemplates,
          [activeFollowupTab]: `${current.trim()} ${token}`,
        },
      });
    } else if (activePreset === "custom_niche") {
      if (nicheMsgKind === "cold") {
        const current = config.categoryColdTemplates[activeNicheTab];
        if (current.includes(token)) return;
        onChange({
          ...config,
          categoryColdTemplates: {
            ...config.categoryColdTemplates,
            [activeNicheTab]: `${current.trim()} ${token}`,
          },
        });
      } else {
        const current = config.nicheTemplates[activeNicheTab];
        if (current.includes(token)) return;
        onChange({
          ...config,
          nicheTemplates: {
            ...config.nicheTemplates,
            [activeNicheTab]: `${current.trim()} ${token}`,
          },
        });
      }
    } else {
      const current = config.presetTemplates[activePreset];
      if (current.includes(token)) return;
      onChange({
        ...config,
        presetTemplates: {
          ...config.presetTemplates,
          [activePreset]: `${current.trim()} ${token}`,
        },
      });
    }
  }

  const currentTemplateValue =
    activePreset === "followups"
      ? config.followUpTemplates[activeFollowupTab]
      : activePreset === "custom_niche"
      ? nicheMsgKind === "cold"
        ? config.categoryColdTemplates[activeNicheTab]
        : config.nicheTemplates[activeNicheTab]
      : config.presetTemplates[activePreset];

  function handleTemplateChange(val: string) {
    if (activePreset === "followups") {
      onChange({
        ...config,
        followUpTemplates: { ...config.followUpTemplates, [activeFollowupTab]: val },
      });
    } else if (activePreset === "custom_niche") {
      if (nicheMsgKind === "cold") {
        onChange({
          ...config,
          categoryColdTemplates: { ...config.categoryColdTemplates, [activeNicheTab]: val },
        });
      } else {
        onChange({
          ...config,
          nicheTemplates: { ...config.nicheTemplates, [activeNicheTab]: val },
        });
      }
    } else {
      onChange({
        ...config,
        presetTemplates: { ...config.presetTemplates, [activePreset]: val },
      });
    }
  }

  function handleQuotePriceChange(id: string, rawPrice: string) {
    const val = parseInt(rawPrice, 10);
    const nextPrice = Number.isFinite(val) && val >= 0 ? val : 0;
    onChange({
      ...config,
      quoteServices: config.quoteServices.map((s) =>
        s.id === id ? { ...s, price: nextPrice } : s
      ),
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#18191C]/55 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        ref={panelRef}
        data-lenis-prevent
        className="relative z-10 flex h-[100dvh] w-full max-w-xl flex-col overflow-y-auto bg-white p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-l-[28px] sm:p-7"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#EEF0F4] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#18191C] text-[#F7F3E8]">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold tracking-tight text-[#18191C]">
                Offer, Demo &amp; Quote Settings
              </h2>
              <p className="text-xs font-medium text-slate-500">
                Configure service presets, personalized demo URL, follow-ups &amp; UPI quotes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Offer Settings"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#F4F5F7] text-[#18191C] hover:bg-[#E5E7EB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Default Service Checkboxes */}
        <div className="mt-5 space-y-2">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Default Auto-Attach Service Toggles
          </span>

          {[
            {
              key: "autoAttachMenuQr" as const,
              title: "Auto-include Menu Redesign + QR Menu",
              desc: "Enabled for Cafés & Restaurants (forms Combined Bundle when Smart QR is also ON)",
              checked: config.autoAttachMenuQr,
              bg: "bg-[#FAF4E6]/75",
            },
            {
              key: "autoAttachSmartQr" as const,
              title: "Auto-include All-in-One Smart QR Stand",
              desc: "Google Reviews + 1-Tap Contact Save & Call + WhatsApp + Instagram",
              checked: config.autoAttachSmartQr,
              bg: "bg-[#EFF6FF]/85",
            },
            {
              key: "preferCustomNicheTemplate" as const,
              title: "Prefer Custom Niche Templates by default",
              desc: "Load editable per-niche template first when opening any lead",
              checked: config.preferCustomNicheTemplate,
              bg: "bg-[#F4F5F7]",
            },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => onChange({ ...config, [item.key]: !item.checked })}
              className={`flex w-full cursor-pointer items-start justify-between gap-3 rounded-2xl ${item.bg} p-3.5 text-left transition hover:opacity-95`}
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#18191C]">{item.title}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{item.desc}</p>
              </div>
              <span
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                  item.checked
                    ? "border-[#18191C] bg-[#18191C] text-white"
                    : "border-slate-300 bg-white text-transparent"
                }`}
              >
                <Check className="h-3 w-3" />
              </span>
            </button>
          ))}
        </div>

        {/* Dedicated Menu QR & All-in-One QR Settings */}
        <div className="mt-5 space-y-3 rounded-3xl border border-[#EEF0F4] bg-[#F8F9FB] p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <QrCode className="h-3.5 w-3.5 text-[#18191C]" />
              Dedicated QR Links &amp; QR Images
            </span>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-500">
              Auto-routed by Niche
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              {
                id: "menu-qr",
                label: "Menu QR URL",
                badge: "Cafés & Restaurants",
                urlValue: config.menuQrUrl,
                urlPlaceholder: "https://yourdomain.com/menu-qr",
                onUrlChange: (val: string) => onChange({ ...config, menuQrUrl: val }),
                imageValue: config.menuQrImage || "",
                onImageChange: (val: string) => onChange({ ...config, menuQrImage: val }),
              },
              {
                id: "allinone-qr",
                label: "All-in-One QR URL",
                badge: "Clothing, Retail & Other",
                urlValue: config.allInOneQrUrl,
                urlPlaceholder: "https://yourdomain.com/smart-qr",
                onUrlChange: (val: string) => onChange({ ...config, allInOneQrUrl: val }),
                imageValue: config.allInOneQrImage || "",
                onImageChange: (val: string) => onChange({ ...config, allInOneQrImage: val }),
              },
            ].map((qr) => (
              <div key={qr.id} className="space-y-2 rounded-2xl bg-white p-3 ring-1 ring-[#E5E7EB]">
                <div className="flex items-center justify-between gap-1">
                  <label
                    htmlFor={qr.id}
                    className="text-xs font-bold text-[#18191C]"
                  >
                    {qr.label}
                  </label>
                  <span className="rounded-full bg-[#F4F5F7] px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                    {qr.badge}
                  </span>
                </div>

                <input
                  id={qr.id}
                  type="url"
                  value={qr.urlValue}
                  onChange={(e) => qr.onUrlChange(e.target.value)}
                  placeholder={qr.urlPlaceholder}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] px-3 py-2 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none focus:border-[#18191C] focus:bg-white sm:text-xs"
                />

                <div className="flex items-center gap-2 pt-0.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F8F9FB]">
                    {qr.imageValue ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={qr.imageValue}
                        alt={`${qr.label} preview`}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <QrCode className="h-4 w-4 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <input
                      type="text"
                      value={qr.imageValue}
                      onChange={(e) => qr.onImageChange(e.target.value)}
                      placeholder="QR image URL (or upload)"
                      className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FB] px-2 py-1 text-base text-[#18191C] placeholder-slate-400 outline-none focus:border-[#18191C] sm:text-[11px]"
                    />
                    <div className="flex items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1 text-[10px] font-bold text-[#18191C] hover:underline">
                        <Upload className="h-2.5 w-2.5" />
                        <span>Upload QR</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = () => {
                              if (typeof reader.result === "string") {
                                qr.onImageChange(reader.result);
                              }
                            };
                            reader.readAsDataURL(file);
                          }}
                        />
                      </label>
                      {qr.imageValue && (
                        <button
                          type="button"
                          onClick={() => qr.onImageChange("")}
                          className="cursor-pointer text-[10px] font-semibold text-rose-600 hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Base Demo URL & UPI Payment Settings */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="offer-base-demo-url"
              className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"
            >
              <Link2 className="h-3.5 w-3.5" />
              Base Demo URL
            </label>
            <input
              id="offer-base-demo-url"
              type="url"
              value={config.baseDemoUrl}
              onChange={(e) => onChange({ ...config, baseDemoUrl: e.target.value })}
              placeholder="https://yourdomain.com/demo"
              className="w-full rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
            />
            <p className="text-[10px] text-slate-400">
              Auto-appends ?name=...&amp;city=...&amp;niche=...
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="offer-upi-id"
              className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"
            >
              <IndianRupee className="h-3.5 w-3.5" />
              UPI ID / Payment Link
            </label>
            <input
              id="offer-upi-id"
              type="text"
              value={config.upiId}
              onChange={(e) => onChange({ ...config, upiId: e.target.value })}
              placeholder="yourname@okaxis or pay link"
              className="w-full rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
            />
            <p className="text-[10px] text-slate-400">Included automatically in quotes</p>
          </div>

          {onBatchSettingsChange && (
            <>
              <div className="space-y-1.5">
                <label
                  htmlFor="offer-daily-limit"
                  className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"
                >
                  Daily Outreach Limit
                </label>
                <input
                  id="offer-daily-limit"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={dailyLimitDraft}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, "");
                    setDailyLimitDraft(digits);
                    const parsed = parseInt(digits, 10);
                    if (digits && Number.isFinite(parsed) && parsed >= 1) {
                      onBatchSettingsChange(Math.min(200, parsed), batchSize);
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseInt(dailyLimitDraft, 10);
                    const clamped =
                      Number.isFinite(parsed) && parsed >= 1 ? Math.min(200, parsed) : 20;
                    setDailyLimitDraft(String(clamped));
                    onBatchSettingsChange(clamped, batchSize);
                  }}
                  placeholder="20"
                  className="w-full rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 font-mono text-base font-bold tabular-nums text-[#18191C] outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="offer-batch-size"
                  className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400"
                >
                  Batch Pacing Size
                </label>
                <input
                  id="offer-batch-size"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={batchSizeDraft}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, "");
                    setBatchSizeDraft(digits);
                    const parsed = parseInt(digits, 10);
                    if (digits && Number.isFinite(parsed) && parsed >= 1) {
                      onBatchSettingsChange(dailyLimit, Math.min(50, parsed));
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseInt(batchSizeDraft, 10);
                    const clamped =
                      Number.isFinite(parsed) && parsed >= 1 ? Math.min(50, parsed) : 5;
                    setBatchSizeDraft(String(clamped));
                    onBatchSettingsChange(dailyLimit, clamped);
                  }}
                  placeholder="5"
                  className="w-full rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 font-mono text-base font-bold tabular-nums text-[#18191C] outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                />
              </div>
            </>
          )}
        </div>

        {/* Editable Quote Service Prices */}
        <div className="mt-5 space-y-2">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Quick Quote Pricing (₹)
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {config.quoteServices.map((srv) => (
              <div
                key={srv.id}
                className="flex items-center justify-between gap-2 rounded-2xl bg-[#F8F9FB] px-3.5 py-2"
              >
                <span className="truncate text-xs font-semibold text-[#18191C]">{srv.label}</span>
                <div className="flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white px-2 py-1">
                  <span className="text-[11px] font-bold text-slate-400">₹</span>
                  <input
                    type="number"
                    min={0}
                    value={srv.price === 0 ? "" : srv.price}
                    placeholder="0"
                    onChange={(e) => handleQuotePriceChange(srv.id, e.target.value)}
                    className="w-16 font-mono text-base font-bold tabular-nums text-[#18191C] outline-none sm:text-xs"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Pitch & Follow-Up Templates Editor */}
        <div className="mt-5 flex-1 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <Sparkles className="h-3.5 w-3.5 text-[#18191C]" />
              Pitch &amp; Follow-Up Presets
            </span>
            <button
              type="button"
              onClick={() => {
                onChange(DEFAULT_OFFER_CONFIG);
                setResetDone(true);
                setTimeout(() => setResetDone(false), 2000);
              }}
              className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#18191C]"
            >
              <RotateCcw className="h-3 w-3" /> {resetDone ? "Defaults restored ✓" : "Reset defaults"}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PRESET_TABS.map((tab) => {
              const selected = activePreset === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivePreset(tab.id)}
                  className={`cursor-pointer rounded-2xl border p-3 text-left transition ${
                    selected
                      ? `border-[#18191C] ${tab.bg} ring-1 ring-[#18191C]`
                      : "border-[#EEF0F4] bg-white hover:bg-[#F8F9FB]"
                  }`}
                >
                  <span className="block text-xs font-bold leading-snug text-[#18191C]">
                    {tab.title}
                  </span>
                  <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">{tab.subtitle}</p>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setActivePreset("followups")}
              className={`sm:col-span-2 flex cursor-pointer items-center justify-between rounded-2xl border p-3 text-left transition ${
                activePreset === "followups"
                  ? "border-[#18191C] bg-[#FAF4E6] ring-1 ring-[#18191C]"
                  : "border-[#EEF0F4] bg-white hover:bg-[#F8F9FB]"
              }`}
            >
              <div>
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#18191C]">
                  <Clock className="h-3.5 w-3.5" /> Follow-Up #1 (48h) &amp; Follow-Up #2 (5d)
                </span>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Editable polite nudge templates with personalized {"{{demo_link}}"}
                </p>
              </div>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#78350F]">
                48h Radar
              </span>
            </button>
          </div>

          {activePreset === "custom_niche" && (
            <div className="space-y-3 rounded-3xl border border-[#E5E7EB] bg-[#F8F9FB] p-3.5">
              <div className="flex flex-wrap gap-1.5">
                {NICHE_CATEGORIES.map((niche) => (
                  <button
                    key={niche.id}
                    type="button"
                    onClick={() => setActiveNicheTab(niche.id)}
                    className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                      activeNicheTab === niche.id
                        ? "bg-[#18191C] text-white"
                        : "bg-white text-slate-600 hover:text-[#18191C]"
                    }`}
                  >
                    {niche.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="category-demo-url"
                  className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500"
                >
                  <Link2 className="h-3 w-3" />
                  {NICHE_CATEGORIES.find((c) => c.id === activeNicheTab)?.label} Demo URL
                </label>
                <input
                  id="category-demo-url"
                  type="url"
                  value={config.categoryDemoUrls?.[activeNicheTab] ?? ""}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      categoryDemoUrls: {
                        ...config.categoryDemoUrls,
                        [activeNicheTab]: e.target.value,
                      },
                    })
                  }
                  placeholder={config.baseDemoUrl || "Falls back to Base Demo URL if empty"}
                  className="w-full rounded-2xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none focus:border-[#18191C] sm:text-xs"
                />
              </div>

              <div className="flex gap-1.5">
                {[
                  { id: "pitch" as const, label: "Pitch Message" },
                  { id: "cold" as const, label: "Cold Message Template" },
                ].map((kind) => (
                  <button
                    key={kind.id}
                    type="button"
                    onClick={() => setNicheMsgKind(kind.id)}
                    className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                      nicheMsgKind === kind.id
                        ? "bg-[#18191C] text-white"
                        : "bg-white text-slate-600 hover:text-[#18191C]"
                    }`}
                  >
                    {kind.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activePreset === "followups" && (
            <div className="flex gap-1.5 pt-1">
              {[
                { id: "followup_48h" as const, label: "Follow-Up #1 (48h)" },
                { id: "followup_5d" as const, label: "Follow-Up #2 (5d)" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFollowupTab(f.id)}
                  className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                    activeFollowupTab === f.id
                      ? "bg-[#18191C] text-white"
                      : "bg-[#F4F5F7] text-slate-600 hover:text-[#18191C]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {/* Variable Insert Chips + Editor */}
          <div className="space-y-2 rounded-3xl bg-[#F8F9FB] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#18191C]">
                {activePreset === "custom_niche"
                  ? nicheMsgKind === "cold"
                    ? "Cold Message Editor"
                    : "Category Pitch Editor"
                  : "Template Editor"}
              </span>
              <div className="flex flex-wrap gap-1">
                {["{{business_name}}", "{{city}}", "{{demo_link}}", "{{upi_id}}"].map((tok) => (
                  <button
                    key={tok}
                    type="button"
                    onClick={() => insertToken(tok)}
                    className="cursor-pointer rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#18191C] shadow-xs hover:bg-[#18191C] hover:text-white"
                  >
                    +{tok}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={5}
              value={currentTemplateValue}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className="w-full resize-none rounded-2xl border border-[#E5E7EB] bg-white p-3.5 text-base leading-relaxed text-[#18191C] outline-none focus:border-[#18191C] sm:text-xs"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="mt-5 flex flex-col-reverse gap-2 border-t border-[#EEF0F4] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-center text-[11px] font-medium text-slate-500 sm:text-left">
            Changes save automatically
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] w-full cursor-pointer rounded-full bg-[#18191C] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#2A2C32] sm:min-h-0 sm:w-auto"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  );
}
