"use client";

import React, { useCallback, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Phone,
  PhoneCall,
  Star,
} from "lucide-react";
import type { CRMLead, CRMCheckField } from "@/lib/crm-types";
import { countProgress, crmToScrapedLead, formatReviewCount } from "@/lib/crm";
import {
  buildLeadDemoLink,
  classifyNiche,
  getNicheMeta,
  resolveLeadOutreach,
  type LeadTemplateOverride,
  type OfferSettingsConfig,
} from "@/lib/offers";
import { upsertSingleLeadToSupabase } from "@/lib/supabase";
import {
  buildTelUrl,
  buildWhatsAppDesktopUrl,
  buildWhatsAppWebUrl,
  renderPitchMessage,
} from "@/lib/whatsapp";

const CHECK_STAGES: { key: CRMCheckField; label: string; short: string }[] = [
  { key: "msg_sent", label: "Msg Sent", short: "Msg" },
  { key: "replied", label: "Replied", short: "Rep" },
  { key: "demo_sent", label: "Demo Sent", short: "Demo" },
  { key: "details_received", label: "Details", short: "Det" },
  { key: "in_progress", label: "Progress", short: "Prog" },
  { key: "delivered", label: "Delivered", short: "Done" },
];

interface CRMTableProps {
  leads: CRMLead[];
  pitchTemplate: string;
  offerConfig?: OfferSettingsConfig;
  leadTemplateOverrides?: Record<string, LeadTemplateOverride>;
  onUpdateLead: (id: string, patch: Partial<CRMLead>) => void;
  onSynced?: () => void;
}

export default function CRMTable({
  leads,
  pitchTemplate,
  offerConfig,
  leadTemplateOverrides,
  onUpdateLead,
  onSynced,
}: CRMTableProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  const showSaved = useCallback((id: string) => {
    setSavedId(id);
    setTimeout(() => setSavedId((prev) => (prev === id ? null : prev)), 1800);
  }, []);

  async function handleToggle(lead: CRMLead, field: CRMCheckField) {
    const now = new Date().toISOString();
    const patch: Partial<CRMLead> = {
      [field]: !lead[field],
      last_updated: now,
    };
    if (field === "msg_sent" && !lead.msg_sent) {
      patch.msg_sent_at = now;
    }
    const updated = { ...lead, ...patch };
    onUpdateLead(lead.id, patch);
    showSaved(lead.id);
    await upsertSingleLeadToSupabase(updated);
    onSynced?.();
  }

  async function handleNotesBlur(lead: CRMLead, notes: string) {
    if (notes === lead.notes) return;
    const patch: Partial<CRMLead> = { notes, last_updated: new Date().toISOString() };
    const updated = { ...lead, ...patch };
    onUpdateLead(lead.id, patch);
    showSaved(lead.id);
    await upsertSingleLeadToSupabase(updated);
    onSynced?.();
  }

  function handleWhatsApp(lead: CRMLead, mode: "desktop" | "web") {
    const scraped = crmToScrapedLead(lead);
    let msg: string;
    if (offerConfig) {
      const niche = classifyNiche(lead._category || lead.niche, lead.business_name, lead.city);
      const nicheLabel = getNicheMeta(niche).label;
      const resolved = resolveLeadOutreach(
        niche,
        offerConfig,
        "initial",
        leadTemplateOverrides?.[lead.id]
      );
      const demoLink = buildLeadDemoLink(
        resolved.demoBaseUrl,
        niche,
        lead.business_name,
        lead.city,
        nicheLabel
      );
      msg = renderPitchMessage(
        resolved.template || pitchTemplate,
        lead.business_name,
        lead.city,
        scraped,
        demoLink,
        { upiId: offerConfig.upiId }
      );
    } else {
      msg = renderPitchMessage(pitchTemplate, lead.business_name, lead.city, scraped);
    }
    const phone = lead._whatsappPhone || lead.contact;
    const url =
      mode === "desktop"
        ? buildWhatsAppDesktopUrl(phone, msg)
        : buildWhatsAppWebUrl(phone, msg);
    if (!lead.msg_sent) {
      handleToggle(lead, "msg_sent");
    }
    if (mode === "desktop") {
      setTimeout(() => {
        window.location.href = url;
      }, 60);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  }

  async function handleCopyPhone(lead: CRMLead) {
    try {
      await navigator.clipboard.writeText(lead.contact);
      setCopiedId(lead.id);
      setTimeout(() => setCopiedId((p) => (p === lead.id ? null : p)), 1500);
    } catch {}
  }

  if (leads.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-3xl bg-[#F8F9FB] py-16 text-center">
        <CheckCircle2 className="mb-3 h-9 w-9 text-slate-300" />
        <p className="text-sm font-semibold text-[#18191C]">No leads match this filter</p>
        <p className="mt-1 text-xs text-slate-500">Scrape leads or switch your city/status filter above.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {/* Desktop Clean Borderless Table */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <tr>
              <th className="px-3 py-2.5 w-10">#</th>
              <th className="px-3 py-2.5 min-w-[200px]">Business</th>
              {CHECK_STAGES.map((s) => (
                <th key={s.key} className="px-2 py-2.5 text-center w-20">
                  <span className="hidden xl:block">{s.label}</span>
                  <span className="xl:hidden">{s.short}</span>
                </th>
              ))}
              <th className="px-3 py-2.5 w-14 text-center">Stage</th>
              <th className="px-3 py-2.5 min-w-[160px]">Notes</th>
              <th className="px-3 py-2.5 w-36 text-right">Outreach</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1F3F5]">
            {leads.map((lead, idx) => {
              const progress = countProgress(lead);
              const isSaved = savedId === lead.id;
              const monogram = lead.business_name.trim().slice(0, 2).toUpperCase() || "LD";
              return (
                <tr
                  key={lead.id}
                  className="group transition-colors hover:bg-[#F8F9FB]"
                >
                  <td className="px-3 py-3 font-mono text-xs tabular-nums text-slate-400">
                    {String(idx + 1).padStart(2, "0")}
                  </td>

                  <td className="px-3 py-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#18191C] font-mono text-[11px] font-bold text-[#F7F3E8]">
                        {monogram}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-[#18191C]">
                            {lead.business_name}
                          </span>
                          {lead._googleMapsUrl && (
                            <a
                              href={lead._googleMapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 text-slate-400 hover:text-[#18191C]"
                              title="Open Google Maps"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                          <span className="font-medium text-slate-700">{lead.city}</span>
                          {lead.niche && <span>· {lead.niche}</span>}
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Phone className="h-2.5 w-2.5 text-slate-400" />
                            {lead.contact}
                            <button
                              type="button"
                              onClick={() => handleCopyPhone(lead)}
                              className="text-slate-400 hover:text-[#18191C]"
                              title="Copy phone"
                            >
                              {copiedId === lead.id ? (
                                <Check className="h-3 w-3 text-emerald-600" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                          </span>
                          {typeof lead._rating === "number" && (() => {
                            const rev = formatReviewCount(lead._reviewsCount);
                            return (
                              <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-mono tabular-nums text-amber-600">
                                <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                                {lead._rating.toFixed(1)}
                                {rev && <span className="text-slate-400">({rev})</span>}
                              </span>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  </td>

                  {CHECK_STAGES.map((s) => (
                    <td key={s.key} className="px-2 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => handleToggle(lead, s.key)}
                        className={`mx-auto flex h-6 w-6 items-center justify-center rounded-full border transition-all active:scale-95 ${
                          lead[s.key]
                            ? "border-[#18191C] bg-[#18191C] text-white shadow-xs"
                            : "border-[#E5E7EB] bg-white text-transparent hover:border-[#18191C]/40"
                        }`}
                        title={s.label}
                      >
                        <Check className="h-3 w-3" />
                      </button>
                    </td>
                  ))}

                  <td className="px-3 py-3 text-center">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                        progress === 6
                          ? "bg-[#E9F7EF] text-emerald-800"
                          : progress > 0
                          ? "bg-[#F1EEFC] text-[#3B2E7E]"
                          : "bg-[#F4F5F7] text-slate-500"
                      }`}
                    >
                      {progress}/6
                    </span>
                  </td>

                  <td className="px-3 py-3">
                    <div className="relative">
                      <input
                        type="text"
                        defaultValue={lead.notes}
                        placeholder="Add notes…"
                        onBlur={(e) => handleNotesBlur(lead, e.target.value)}
                        className="w-full rounded-xl border border-transparent bg-transparent px-2.5 py-1.5 text-base text-slate-700 placeholder-slate-400 outline-none transition focus:border-[#E5E7EB] focus:bg-white sm:text-xs"
                      />
                      {isSaved && (
                        <span className="absolute -top-4 right-1 text-[10px] font-semibold text-emerald-600">
                          Synced ✓
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="px-3 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <a
                        href={buildTelUrl(lead.contact, lead._whatsappPhone)}
                        className="rounded-full bg-[#F4F5F7] p-1.5 text-slate-700 transition hover:bg-[#E9F7EF] hover:text-[#14532D]"
                        title={`Call ${lead.contact}`}
                      >
                        <PhoneCall className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => handleWhatsApp(lead, "desktop")}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#18191C] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#2A2C32] active:scale-[0.97]"
                        title="Open in WhatsApp Desktop"
                      >
                        <ExternalLink className="h-3 w-3" /> WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => handleWhatsApp(lead, "web")}
                        className="rounded-full bg-[#F4F5F7] p-1.5 text-slate-600 transition hover:bg-[#E5E7EB] hover:text-[#18191C]"
                        title="Open WhatsApp Web"
                      >
                        <Globe className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="lg:hidden space-y-3">
        {leads.map((lead, idx) => {
          const progress = countProgress(lead);
          const isSaved = savedId === lead.id;
          return (
            <div key={lead.id} className="rounded-3xl bg-[#F8F9FB] p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] tabular-nums text-slate-400">
                      #{String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#18191C]">
                      {progress}/6
                    </span>
                    {isSaved && (
                      <span className="text-[10px] font-semibold text-emerald-600">Synced ✓</span>
                    )}
                  </div>
                  <p className="mt-1 truncate font-bold text-[#18191C]">{lead.business_name}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                    <span className="font-medium text-slate-700">{lead.city}</span>
                    {lead.niche && <span>· {lead.niche}</span>}
                    <span className="font-mono tabular-nums">{lead.contact}</span>
                    {typeof lead._rating === "number" && (() => {
                      const rev = formatReviewCount(lead._reviewsCount);
                      return (
                        <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-mono font-semibold tabular-nums text-amber-600">
                          <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                          {lead._rating.toFixed(1)}
                          {rev && <span className="text-slate-400">({rev})</span>}
                        </span>
                      );
                    })()}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {CHECK_STAGES.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => handleToggle(lead, s.key)}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      lead[s.key]
                        ? "border-[#18191C] bg-[#18191C] text-white"
                        : "border-[#E5E7EB] bg-white text-slate-500"
                    }`}
                  >
                    <Check className={`h-3 w-3 ${lead[s.key] ? "opacity-100" : "opacity-25"}`} />
                    {s.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                defaultValue={lead.notes}
                placeholder="Notes…"
                onBlur={(e) => handleNotesBlur(lead, e.target.value)}
                className="w-full rounded-2xl border border-[#E5E7EB] bg-white px-3 py-2 text-base text-[#18191C] placeholder-slate-400 outline-none focus:border-[#18191C] sm:text-xs"
              />

              <div className="flex items-center gap-2 pt-1">
                <a
                  href={buildTelUrl(lead.contact, lead._whatsappPhone)}
                  className="inline-flex items-center justify-center gap-1 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-[#18191C] shadow-xs"
                  title={`Call ${lead.contact}`}
                >
                  <PhoneCall className="h-3.5 w-3.5" /> Call
                </a>
                <button
                  type="button"
                  onClick={() => handleWhatsApp(lead, "desktop")}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[#18191C] py-2 text-xs font-semibold text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => handleWhatsApp(lead, "web")}
                  className="rounded-full bg-white p-2 text-slate-600 shadow-xs"
                  title="WhatsApp Web"
                >
                  <Globe className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
