"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
  onChange: (next: OfferSettingsConfig) => Promise<boolean | void> | void;
  dailyLimit?: number;
  batchSize?: number;
  onBatchSettingsChange?: (dailyLimit: number, batchSize: number) => void;
}

type DrawerSection = "services" | "templates" | "pricing";

type PresetTab =
  | "hospitality_bundle"
  | "menu_redesign"
  | "smart_qr"
  | "custom_niche"
  | "followups";

const SECTION_TABS: { id: DrawerSection; label: string }[] = [
  { id: "services", label: "Services & Links" },
  { id: "templates", label: "Pitch & Follow-Ups" },
  { id: "pricing", label: "Pricing & Limits" },
];

const PRESET_TABS: { id: PresetTab; title: string; subtitle: string; bg: string }[] = [
  {
    id: "custom_niche",
    title: "Category Pitch, Cold & Demo",
    subtitle: "Auto-matched pitch, cold message & demo URL per category",
    bg: "bg-[#E9F7EF]",
  },
  {
    id: "hospitality_bundle",
    title: "Combined Hospitality Bundle",
    subtitle: "Menu Redesign + Web QR Menu + Smart QR Stand",
    bg: "bg-[#FAF4E6]",
  },
  {
    id: "menu_redesign",
    title: "Menu Redesign + QR Only",
    subtitle: "Upgrade paper/PDF menus into interactive menus",
    bg: "bg-[#F1EEFC]",
  },
  {
    id: "smart_qr",
    title: "All-in-One Smart QR Stand",
    subtitle: "Google Review + Contact Save + WhatsApp + IG",
    bg: "bg-[#EFF6FF]",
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
  const [activeSection, setActiveSection] = useState<DrawerSection>("services");
  const [activePreset, setActivePreset] = useState<PresetTab>("custom_niche");
  const [activeNicheTab, setActiveNicheTab] = useState<NicheCategory>("hospitality");
  const [activeFollowupTab, setActiveFollowupTab] = useState<"followup_48h" | "followup_5d">(
    "followup_48h"
  );
  const [nicheMsgKind, setNicheMsgKind] = useState<"pitch" | "cold">(
    () => config.activeCategoryMessageMode || "pitch"
  );

  // Local buffered config so typing never re-renders the parent page or shifts scroll/cursor
  const [draftConfig, setDraftConfig] = useState<OfferSettingsConfig>(() => config);
  const draftRef = useRef<OfferSettingsConfig>(config);
  const dirtyRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [dailyLimitDraft, setDailyLimitDraft] = useState<string>(() => String(dailyLimit));
  const [batchSizeDraft, setBatchSizeDraft] = useState<string>(() => String(batchSize));
  const [resetDone, setResetDone] = useState(false);

  const panelRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Sync external config updates only when user is not actively typing dirty changes
  useEffect(() => {
    if (dirtyRef.current) return;
    draftRef.current = config;
    const raf = requestAnimationFrame(() => {
      setDraftConfig(config);
      setNicheMsgKind(config.activeCategoryMessageMode || "pitch");
    });
    return () => cancelAnimationFrame(raf);
  }, [config]);

  const flushCommit = useCallback(async (overrideConfig?: OfferSettingsConfig) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (!dirtyRef.current && !overrideConfig) return;

    const payload = overrideConfig ?? draftRef.current;
    dirtyRef.current = false;
    setSaveState("saving");
    try {
      await onChangeRef.current(payload);
      setSaveState("saved");
      if (savedBadgeTimerRef.current) clearTimeout(savedBadgeTimerRef.current);
      savedBadgeTimerRef.current = setTimeout(() => setSaveState("idle"), 2000);
    } catch {
      setSaveState("idle");
    }
  }, []);

  const scheduleCommit = useCallback(
    (next: OfferSettingsConfig, immediate = false) => {
      draftRef.current = next;
      setDraftConfig(next);
      dirtyRef.current = true;
      setSaveState("saving");

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (immediate) {
        void flushCommit(next);
        return;
      }

      debounceTimerRef.current = setTimeout(() => {
        void flushCommit(draftRef.current);
      }, 450);
    },
    [flushCommit]
  );

  const handleCloseCleanly = useCallback(() => {
    void flushCommit();
    onCloseRef.current();
  }, [flushCommit]);

  // Flush unsaved edits cleanly on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      if (savedBadgeTimerRef.current) {
        clearTimeout(savedBadgeTimerRef.current);
      }
      if (dirtyRef.current) {
        dirtyRef.current = false;
        void onChangeRef.current(draftRef.current);
      }
    };
  }, []);

  // Play entrance animation ONLY once when drawer opens (never on parent re-renders)
  useEffect(() => {
    if (!open || !panelRef.current) return;
    gsap.fromTo(
      panelRef.current,
      { x: 24, opacity: 0 },
      { x: 0, opacity: 1, duration: 0.24, ease: "power3.out", clearProps: "transform" }
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleCloseCleanly();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, handleCloseCleanly]);

  if (!open) return null;

  function insertToken(token: string) {
    const base = draftRef.current;
    if (activePreset === "followups") {
      const current = base.followUpTemplates[activeFollowupTab];
      if (current.includes(token)) return;
      scheduleCommit(
        {
          ...base,
          followUpTemplates: {
            ...base.followUpTemplates,
            [activeFollowupTab]: `${current.trim()} ${token}`,
          },
        },
        true
      );
    } else if (activePreset === "custom_niche") {
      if (nicheMsgKind === "cold") {
        const current = base.categoryColdTemplates[activeNicheTab];
        if (current.includes(token)) return;
        scheduleCommit(
          {
            ...base,
            preferCustomNicheTemplate: true,
            activeCategoryMessageMode: "cold",
            categoryColdTemplates: {
              ...base.categoryColdTemplates,
              [activeNicheTab]: `${current.trim()} ${token}`,
            },
          },
          true
        );
      } else {
        const current = base.nicheTemplates[activeNicheTab];
        if (current.includes(token)) return;
        scheduleCommit(
          {
            ...base,
            preferCustomNicheTemplate: true,
            activeCategoryMessageMode: "pitch",
            nicheTemplates: {
              ...base.nicheTemplates,
              [activeNicheTab]: `${current.trim()} ${token}`,
            },
          },
          true
        );
      }
    } else {
      const current = base.presetTemplates[activePreset];
      if (current.includes(token)) return;
      scheduleCommit(
        {
          ...base,
          presetTemplates: {
            ...base.presetTemplates,
            [activePreset]: `${current.trim()} ${token}`,
          },
        },
        true
      );
    }
  }

  const currentTemplateValue =
    activePreset === "followups"
      ? draftConfig.followUpTemplates[activeFollowupTab]
      : activePreset === "custom_niche"
      ? nicheMsgKind === "cold"
        ? draftConfig.categoryColdTemplates[activeNicheTab]
        : draftConfig.nicheTemplates[activeNicheTab]
      : draftConfig.presetTemplates[activePreset];

  function handleTemplateChange(val: string) {
    const base = draftRef.current;
    if (activePreset === "followups") {
      scheduleCommit({
        ...base,
        followUpTemplates: { ...base.followUpTemplates, [activeFollowupTab]: val },
      });
    } else if (activePreset === "custom_niche") {
      if (nicheMsgKind === "cold") {
        scheduleCommit({
          ...base,
          preferCustomNicheTemplate: true,
          activeCategoryMessageMode: "cold",
          categoryColdTemplates: { ...base.categoryColdTemplates, [activeNicheTab]: val },
        });
      } else {
        scheduleCommit({
          ...base,
          preferCustomNicheTemplate: true,
          activeCategoryMessageMode: "pitch",
          nicheTemplates: { ...base.nicheTemplates, [activeNicheTab]: val },
        });
      }
    } else {
      scheduleCommit({
        ...base,
        presetTemplates: { ...base.presetTemplates, [activePreset]: val },
      });
    }
  }

  function handleQuotePriceChange(id: string, rawPrice: string) {
    const val = parseInt(rawPrice, 10);
    const nextPrice = Number.isFinite(val) && val >= 0 ? val : 0;
    const base = draftRef.current;
    scheduleCommit({
      ...base,
      quoteServices: base.quoteServices.map((s) =>
        s.id === id ? { ...s, price: nextPrice } : s
      ),
    });
  }

  const saveIndicatorText =
    saveState === "saving"
      ? "Saving..."
      : saveState === "saved"
      ? "Saved"
      : "Changes save automatically";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#18191C]/55 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={handleCloseCleanly} aria-hidden="true" />
      <aside
        ref={panelRef}
        className="relative z-10 flex h-[100dvh] w-full max-w-xl flex-col overflow-hidden bg-white shadow-2xl sm:rounded-l-[28px]"
      >
        {/* Pinned Header + Clean Section Switcher */}
        <div className="shrink-0 space-y-4 border-b border-[#EEF0F4] bg-white px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-4 sm:px-7 sm:pt-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#18191C] text-[#F7F3E8] shadow-xs">
                <Layers className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold tracking-tight text-[#18191C] sm:text-lg">
                  Offer, Demo &amp; Quote Settings
                </h2>
                <p className="text-xs font-medium text-slate-500">
                  Organized rules for QR offers, templates &amp; quotes
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseCleanly}
              aria-label="Close Offer Settings"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#F4F5F7] text-[#18191C] transition hover:bg-[#E5E7EB]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Offer settings sections"
            className="grid grid-cols-3 gap-1 rounded-2xl bg-[#F4F5F7] p-1"
          >
            {SECTION_TABS.map((tab) => {
              const selected = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    void flushCommit();
                    setActiveSection(tab.id);
                  }}
                  className={`min-h-[36px] cursor-pointer rounded-xl px-2 py-1.5 text-[11px] font-bold transition sm:text-xs ${
                    selected
                      ? "bg-[#18191C] text-white shadow-xs"
                      : "text-slate-600 hover:text-[#18191C]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Clean Scrollable Body */}
        <div
          data-lenis-prevent
          className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-7 sm:py-6"
        >
          {/* SECTION 1: SERVICES & LINKS */}
          {activeSection === "services" && (
            <>
              <section className="space-y-3 rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Auto-Attach Service Rules
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-[#ECEEF2]">
                    By Business Niche
                  </span>
                </div>

                <div className="space-y-2.5">
                  {[
                    {
                      key: "autoAttachMenuQr" as const,
                      title: "Menu Redesign + QR Menu",
                      desc: "Applies to Cafés & Restaurants (pairs with Smart QR for Combined Bundle)",
                      checked: draftConfig.autoAttachMenuQr,
                      accent: "bg-[#FAF4E6] ring-[#F2E6CA]",
                    },
                    {
                      key: "autoAttachSmartQr" as const,
                      title: "All-in-One Smart QR Stand",
                      desc: "Google Reviews + 1-Tap Contact Save & Call + WhatsApp + IG",
                      checked: draftConfig.autoAttachSmartQr,
                      accent: "bg-[#EFF6FF] ring-[#DBEAFE]",
                    },
                    {
                      key: "preferCustomNicheTemplate" as const,
                      title: "Prefer Custom Niche Templates",
                      desc: "Load each category's custom template first when opening a lead",
                      checked: draftConfig.preferCustomNicheTemplate,
                      accent: "bg-white ring-[#E5E7EB]",
                    },
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        scheduleCommit(
                          { ...draftRef.current, [item.key]: !item.checked },
                          true
                        )
                      }
                      className={`flex w-full cursor-pointer items-start justify-between gap-3 rounded-xl p-3.5 text-left ring-1 transition hover:brightness-[0.99] ${item.accent}`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#18191C]">{item.title}</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                          {item.desc}
                        </p>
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
              </section>

              <section className="space-y-2.5 rounded-2xl border border-[#ECEEF2] bg-white p-4 shadow-2xs sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#18191C]">Default WhatsApp App on Mobile</p>
                    <p className="text-[11px] text-slate-500">
                      Choose which app opens when tapping WhatsApp buttons on iPhone/Android
                    </p>
                  </div>
                  <div className="inline-flex rounded-full bg-[#F4F5F7] p-0.5 text-[11px] font-bold">
                    {(
                      [
                        { id: "business" as const, label: "WhatsApp Business" },
                        { id: "standard" as const, label: "Standard WhatsApp" },
                      ] as const
                    ).map((opt) => {
                      const active = (draftConfig.whatsappApp || "business") === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            scheduleCommit(
                              { ...draftRef.current, whatsappApp: opt.id },
                              true
                            )
                          }
                          className={`cursor-pointer rounded-full px-3 py-1 transition ${
                            active
                              ? "bg-[#18191C] text-white"
                              : "text-slate-600 hover:text-[#18191C]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              <section className="space-y-2.5 rounded-2xl border border-[#ECEEF2] bg-white p-4 shadow-2xs sm:p-5">
                <label
                  htmlFor="offer-base-demo-url"
                  className="flex items-center gap-1.5 text-xs font-bold text-[#18191C]"
                >
                  <Link2 className="h-3.5 w-3.5 text-slate-500" />
                  Default Base Demo URL
                </label>
                <input
                  id="offer-base-demo-url"
                  type="url"
                  value={draftConfig.baseDemoUrl}
                  onChange={(e) =>
                    scheduleCommit({ ...draftRef.current, baseDemoUrl: e.target.value })
                  }
                  onBlur={() => void flushCommit()}
                  placeholder="https://yourdomain.com/demo"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                />
                <p className="text-[11px] text-slate-400">
                  Fallback when no category demo URL is set. Auto-appends ?name=...&amp;city=...&amp;niche=...
                </p>
              </section>

              <section className="space-y-3 rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[#18191C]">
                    <QrCode className="h-4 w-4 text-[#18191C]" />
                    Dedicated QR Links &amp; Uploaded Images
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-[#ECEEF2]">
                    Auto-routed
                  </span>
                </div>

                <div className="space-y-3">
                  {[
                    {
                      id: "menu-qr",
                      label: "Menu QR Link",
                      badge: "Cafés & Restaurants",
                      urlKey: "menuQrUrl" as const,
                      imageKey: "menuQrImage" as const,
                      urlValue: draftConfig.menuQrUrl,
                      urlPlaceholder: "https://yourdomain.com/menu-qr",
                      imageValue: draftConfig.menuQrImage || "",
                    },
                    {
                      id: "allinone-qr",
                      label: "All-in-One Smart QR Link",
                      badge: "Clothing, Retail & Other",
                      urlKey: "allInOneQrUrl" as const,
                      imageKey: "allInOneQrImage" as const,
                      urlValue: draftConfig.allInOneQrUrl,
                      urlPlaceholder: "https://yourdomain.com/smart-qr",
                      imageValue: draftConfig.allInOneQrImage || "",
                    },
                  ].map((qr) => (
                    <div
                      key={qr.id}
                      className="space-y-3 rounded-xl border border-[#ECEEF2] bg-white p-3.5 shadow-2xs sm:p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor={qr.id} className="text-xs font-bold text-[#18191C]">
                          {qr.label}
                        </label>
                        <span className="rounded-full bg-[#F4F5F7] px-2.5 py-0.5 text-[10px] font-semibold text-slate-600">
                          {qr.badge}
                        </span>
                      </div>

                      <input
                        id={qr.id}
                        type="url"
                        value={qr.urlValue}
                        onChange={(e) =>
                          scheduleCommit({
                            ...draftRef.current,
                            [qr.urlKey]: e.target.value,
                          })
                        }
                        onBlur={() => void flushCommit()}
                        placeholder={qr.urlPlaceholder}
                        className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                      />

                      <div className="flex items-center gap-3">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E5E7EB] bg-[#F8F9FB]">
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
                        <div className="min-w-0 flex-1 space-y-2">
                          <input
                            type="text"
                            value={qr.imageValue}
                            onChange={(e) =>
                              scheduleCommit({
                                ...draftRef.current,
                                [qr.imageKey]: e.target.value,
                              })
                            }
                            onBlur={() => void flushCommit()}
                            placeholder="QR image URL (or upload below)"
                            className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] px-3 py-1.5 text-base text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                          />
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#F4F5F7] px-3 py-1 text-[11px] font-bold text-[#18191C] transition hover:bg-[#E5E7EB]">
                              <Upload className="h-3 w-3" />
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
                                      scheduleCommit(
                                        {
                                          ...draftRef.current,
                                          [qr.imageKey]: reader.result,
                                        },
                                        true
                                      );
                                    }
                                  };
                                  reader.readAsDataURL(file);
                                }}
                              />
                            </label>
                            {qr.imageValue && (
                              <button
                                type="button"
                                onClick={() =>
                                  scheduleCommit(
                                    { ...draftRef.current, [qr.imageKey]: "" },
                                    true
                                  )
                                }
                                className="cursor-pointer text-[11px] font-semibold text-rose-600 hover:underline"
                              >
                                Remove image
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          {/* SECTION 2: PITCH & FOLLOW-UPS */}
          {activeSection === "templates" && (
            <>
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
                    <Sparkles className="h-3.5 w-3.5 text-[#18191C]" />
                    Choose Message Preset
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      scheduleCommit(DEFAULT_OFFER_CONFIG, true);
                      setResetDone(true);
                      setTimeout(() => setResetDone(false), 2000);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#F4F5F7] px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:text-[#18191C]"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {resetDone ? "Defaults restored ✓" : "Reset defaults"}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {PRESET_TABS.map((tab) => {
                    const selected = activePreset === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          void flushCommit();
                          setActivePreset(tab.id);
                        }}
                        className={`cursor-pointer rounded-2xl border p-3.5 text-left transition ${
                          selected
                            ? `border-[#18191C] ${tab.bg} ring-1 ring-[#18191C]`
                            : "border-[#ECEEF2] bg-white hover:bg-[#FAFBFB]"
                        }`}
                      >
                        <span className="block text-xs font-bold leading-snug text-[#18191C]">
                          {tab.title}
                        </span>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                          {tab.subtitle}
                        </p>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      void flushCommit();
                      setActivePreset("followups");
                    }}
                    className={`sm:col-span-2 flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition ${
                      activePreset === "followups"
                        ? "border-[#18191C] bg-[#FAF4E6] ring-1 ring-[#18191C]"
                        : "border-[#ECEEF2] bg-white hover:bg-[#FAFBFB]"
                    }`}
                  >
                    <div>
                      <span className="flex items-center gap-1.5 text-xs font-bold text-[#18191C]">
                        <Clock className="h-3.5 w-3.5" /> Follow-Up #1 (48h) &amp; Follow-Up #2 (5d)
                      </span>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Polite nudge templates with personalized {"{{demo_link}}"}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#78350F] ring-1 ring-[#F2E6CA]">
                      48h Radar
                    </span>
                  </button>
                </div>
              </section>

              {activePreset === "custom_niche" && (
                <section className="space-y-3.5 rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-4 sm:p-5">
                  <div className="space-y-2">
                    <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Business Category
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {NICHE_CATEGORIES.map((niche) => (
                        <button
                          key={niche.id}
                          type="button"
                          onClick={() => {
                            void flushCommit();
                            setActiveNicheTab(niche.id);
                          }}
                          className={`cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold transition ${
                            activeNicheTab === niche.id
                              ? "bg-[#18191C] text-white"
                              : "bg-white text-slate-600 ring-1 ring-[#ECEEF2] hover:text-[#18191C]"
                          }`}
                        >
                          {niche.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="category-demo-url"
                      className="flex items-center gap-1.5 text-[11px] font-bold text-[#18191C]"
                    >
                      <Link2 className="h-3 w-3 text-slate-500" />
                      {NICHE_CATEGORIES.find((c) => c.id === activeNicheTab)?.label} Demo URL
                    </label>
                    <input
                      id="category-demo-url"
                      type="url"
                      value={draftConfig.categoryDemoUrls?.[activeNicheTab] ?? ""}
                      onChange={(e) => {
                        const base = draftRef.current;
                        scheduleCommit({
                          ...base,
                          categoryDemoUrls: {
                            ...base.categoryDemoUrls,
                            [activeNicheTab]: e.target.value,
                          },
                        });
                      }}
                      onBlur={() => void flushCommit()}
                      placeholder={
                        draftConfig.baseDemoUrl || "Falls back to Base Demo URL if empty"
                      }
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] sm:text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-2">
                      {[
                        { id: "pitch" as const, label: "Default Message" },
                        { id: "cold" as const, label: "Short / Cold" },
                      ].map((kind) => (
                        <button
                          key={kind.id}
                          type="button"
                          onClick={() => {
                            void flushCommit();
                            setNicheMsgKind(kind.id);
                            scheduleCommit(
                              {
                                ...draftRef.current,
                                preferCustomNicheTemplate: true,
                                activeCategoryMessageMode: kind.id,
                              },
                              true
                            );
                          }}
                          className={`cursor-pointer rounded-full px-3.5 py-1.5 text-[11px] font-bold transition ${
                            nicheMsgKind === kind.id
                              ? "bg-[#18191C] text-white"
                              : "bg-white text-slate-600 ring-1 ring-[#ECEEF2] hover:text-[#18191C]"
                          }`}
                        >
                          {kind.label}
                        </button>
                      ))}
                    </div>
                    <span className="rounded-full bg-[#E9F7EF] px-2.5 py-0.5 text-[10px] font-bold text-[#14532D]">
                      Auto-fills shop name &amp; city
                    </span>
                  </div>
                </section>
              )}

              {activePreset === "followups" && (
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: "followup_48h" as const, label: "Follow-Up #1 (48h)" },
                    { id: "followup_5d" as const, label: "Follow-Up #2 (5d)" },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        void flushCommit();
                        setActiveFollowupTab(f.id);
                      }}
                      className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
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

              <section className="space-y-3 rounded-2xl border border-[#ECEEF2] bg-white p-4 shadow-2xs sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#18191C]">
                    {activePreset === "custom_niche"
                      ? `${NICHE_CATEGORIES.find((c) => c.id === activeNicheTab)?.shortLabel} · ${
                          nicheMsgKind === "cold" ? "Cold Message" : "Pitch Message"
                        }`
                      : activePreset === "followups"
                      ? activeFollowupTab === "followup_48h"
                        ? "Follow-Up #1 (48h)"
                        : "Follow-Up #2 (5d)"
                      : "Preset Template Editor"}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {["{{business_name}}", "{{city}}", "{{demo_link}}", "{{upi_id}}"].map(
                      (tok) => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => insertToken(tok)}
                          className="cursor-pointer rounded-full bg-[#F4F5F7] px-2.5 py-1 font-mono text-[10px] font-bold text-[#18191C] transition hover:bg-[#18191C] hover:text-white"
                        >
                          +{tok}
                        </button>
                      )
                    )}
                  </div>
                </div>
                <textarea
                  rows={6}
                  value={currentTemplateValue}
                  onChange={(e) => handleTemplateChange(e.target.value)}
                  onBlur={() => void flushCommit()}
                  placeholder="Write your outreach message template..."
                  className="w-full resize-none rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] p-3.5 text-base leading-relaxed text-[#18191C] outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                />
              </section>
            </>
          )}

          {/* SECTION 3: PRICING & LIMITS */}
          {activeSection === "pricing" && (
            <>
              <section className="space-y-2.5 rounded-2xl border border-[#ECEEF2] bg-white p-4 shadow-2xs sm:p-5">
                <label
                  htmlFor="offer-upi-id"
                  className="flex items-center gap-1.5 text-xs font-bold text-[#18191C]"
                >
                  <IndianRupee className="h-3.5 w-3.5 text-slate-500" />
                  UPI ID / Payment Link
                </label>
                <input
                  id="offer-upi-id"
                  type="text"
                  value={draftConfig.upiId}
                  onChange={(e) =>
                    scheduleCommit({ ...draftRef.current, upiId: e.target.value })
                  }
                  onBlur={() => void flushCommit()}
                  placeholder="yourname@okaxis or pay link"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                />
                <p className="text-[11px] text-slate-400">
                  Included automatically when generating WhatsApp quotes and {"{{upi_id}}"}.
                </p>
              </section>

              <section className="space-y-3 rounded-2xl border border-[#ECEEF2] bg-[#FAFBFB] p-4 sm:p-5">
                <span className="block text-xs font-bold text-[#18191C]">
                  Quick Quote Service Pricing (₹)
                </span>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {draftConfig.quoteServices.map((srv) => (
                    <div
                      key={srv.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#ECEEF2] bg-white px-3.5 py-2.5 shadow-2xs"
                    >
                      <span className="truncate text-xs font-semibold text-[#18191C]">
                        {srv.label}
                      </span>
                      <div className="flex shrink-0 items-center gap-1 rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] px-2.5 py-1">
                        <span className="text-[11px] font-bold text-slate-400">₹</span>
                        <input
                          type="number"
                          min={0}
                          value={srv.price === 0 ? "" : srv.price}
                          placeholder="0"
                          onChange={(e) => handleQuotePriceChange(srv.id, e.target.value)}
                          onBlur={() => void flushCommit()}
                          className="w-16 bg-transparent font-mono text-base font-bold tabular-nums text-[#18191C] outline-none sm:text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {onBatchSettingsChange && (
                <section className="space-y-3 rounded-2xl border border-[#ECEEF2] bg-white p-4 shadow-2xs sm:p-5">
                  <div>
                    <span className="block text-xs font-bold text-[#18191C]">
                      Daily Batch &amp; Pacing Limits
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Controls the Daily Batch meter and batch grouping on your main dashboard.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="offer-daily-limit"
                        className="block text-[11px] font-bold uppercase tracking-wider text-slate-500"
                      >
                        Daily Limit (1–200)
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
                        }}
                        onBlur={() => {
                          const parsed = parseInt(dailyLimitDraft, 10);
                          const clamped =
                            Number.isFinite(parsed) && parsed >= 1 ? Math.min(200, parsed) : 20;
                          setDailyLimitDraft(String(clamped));
                          onBatchSettingsChange(clamped, batchSize);
                        }}
                        placeholder="20"
                        className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 font-mono text-base font-bold tabular-nums text-[#18191C] outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="offer-batch-size"
                        className="block text-[11px] font-bold uppercase tracking-wider text-slate-500"
                      >
                        Batch Pacing Size (1–50)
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
                        }}
                        onBlur={() => {
                          const parsed = parseInt(batchSizeDraft, 10);
                          const clamped =
                            Number.isFinite(parsed) && parsed >= 1 ? Math.min(50, parsed) : 5;
                          setBatchSizeDraft(String(clamped));
                          onBatchSettingsChange(dailyLimit, clamped);
                        }}
                        placeholder="5"
                        className="w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 font-mono text-base font-bold tabular-nums text-[#18191C] outline-none transition focus:border-[#18191C] focus:bg-white sm:text-xs"
                      />
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Pinned Unobstructed Footer (Fixed-height status text prevents layout shift) */}
        <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-[#EEF0F4] bg-white px-4 py-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <span
            className={`min-h-[18px] text-center text-[11px] font-semibold transition-colors sm:text-left ${
              saveState === "saving"
                ? "text-amber-600"
                : saveState === "saved"
                ? "text-emerald-600"
                : "text-slate-500"
            }`}
          >
            {saveIndicatorText}
          </span>
          <button
            type="button"
            onClick={handleCloseCleanly}
            className="min-h-[42px] w-full cursor-pointer rounded-full bg-[#18191C] px-6 py-2.5 text-xs font-bold text-white transition hover:bg-[#2A2C32] sm:min-h-0 sm:w-auto"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  );
}
