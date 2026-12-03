"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  MapPin,
  MessageSquare,
  Phone,
  RotateCcw,
  Send,
  Star,
  X,
} from "lucide-react";
import type { ScrapedLead } from "@/lib/types";
import type { CRMCheckField, CRMLead } from "@/lib/crm-types";
import { buildWhatsAppDesktopUrl, buildWhatsAppWebUrl, renderPitchMessage } from "@/lib/whatsapp";

const PIPELINE_STAGES: { key: CRMCheckField; label: string; pastel: string }[] = [
  { key: "msg_sent", label: "Msg Sent", pastel: "bg-[#F1EEFC] text-[#3B2E7E] border-[#DDD6FE]" },
  { key: "replied", label: "Replied", pastel: "bg-[#E9F7EF] text-[#14532D] border-[#BBF7D0]" },
  { key: "demo_sent", label: "Demo Sent", pastel: "bg-[#FAF4E6] text-[#78350F] border-[#FDE68A]" },
  { key: "details_received", label: "Details Recv.", pastel: "bg-[#EFF6FF] text-[#1E3A8A] border-[#BFDBFE]" },
  { key: "in_progress", label: "In Progress", pastel: "bg-[#F4F5F7] text-[#18191C] border-[#D1D5DB]" },
  { key: "delivered", label: "Delivered", pastel: "bg-[#18191C] text-white border-[#18191C]" },
];

interface LeadDrawerProps {
  lead: ScrapedLead | null;
  serialName: string;
  crmLead?: CRMLead;
  location: string;
  pitchTemplate: string;
  isStarred: boolean;
  onToggleStar: (id: string) => void;
  onClose: () => void;
  onToggleStage: (lead: ScrapedLead, field: CRMCheckField) => void;
  onSaveNotes: (lead: ScrapedLead, notes: string) => void;
  onSendWhatsApp: (lead: ScrapedLead, mode: "desktop" | "web", customMessage?: string) => void;
}

export default function LeadDrawer({
  lead,
  serialName,
  crmLead,
  location,
  pitchTemplate,
  isStarred,
  onToggleStar,
  onClose,
  onToggleStage,
  onSaveNotes,
  onSendWhatsApp,
}: LeadDrawerProps) {
  const defaultMsg = lead
    ? renderPitchMessage(pitchTemplate, lead.title, location, lead)
    : "";

  const [message, setMessage] = useState(defaultMsg);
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

  useEffect(() => {
    if (!lead) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lead, onClose]);

  if (!lead) return null;

  const monogram = lead.title.trim().slice(0, 2).toUpperCase() || "LD";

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

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#18191C]/50 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        data-lenis-prevent
        className="relative z-10 flex h-full w-full max-w-lg flex-col overflow-y-auto bg-white p-6 shadow-2xl sm:rounded-l-[28px] sm:p-7"
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#EEF0F4] pb-5">
          <div className="flex items-center gap-3.5 min-w-0">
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
              <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
                {serialName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F4F5F7] text-[#18191C] transition hover:bg-[#E5E7EB]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Contact & Meta Card */}
        <div className="mt-5 rounded-3xl bg-[#F3F7FC] p-4 space-y-2.5">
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
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {typeof lead.rating === "number" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-[#18191C]">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {lead.rating.toFixed(1)}
                  {typeof lead.reviewsCount === "number" && (
                    <span className="text-slate-400">({lead.reviewsCount})</span>
                  )}
                </span>
              )}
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

        {/* Pipeline Stage Toggles (Syncs to Google Sheet) */}
        <div className="mt-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Pipeline Stages (Google Sheet Sync)
            </span>
            {crmLead?.last_updated && (
              <span className="text-[11px] text-slate-400">
                Auto-syncs live
              </span>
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
                  className={`flex items-center justify-between rounded-2xl border px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98] ${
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
            <label htmlFor="drawer-notes" className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Lead Notes (Sheet Column L)
            </label>
            {notesSaved && (
              <span className="rounded-full bg-[#E9F7EF] px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                Saved to Sheet ✓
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
              className="flex-1 rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2.5 text-xs text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white"
            />
            <button
              type="button"
              onClick={handleNotesCommit}
              className="rounded-2xl bg-[#F4F5F7] px-3.5 py-2 text-xs font-semibold text-[#18191C] transition hover:bg-[#E5E7EB]"
            >
              Save
            </button>
          </div>
        </div>

        {/* Custom WhatsApp Message */}
        <div className="mt-5 flex-1 space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="drawer-pitch" className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              <MessageSquare className="h-3.5 w-3.5 text-[#18191C]" />
              Customize WhatsApp Message
            </label>
            <button
              type="button"
              onClick={() => setMessage(defaultMsg)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-[#18191C]"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          </div>
          <textarea
            id="drawer-pitch"
            rows={5}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full resize-none rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] p-3.5 text-sm leading-relaxed text-[#18191C] outline-none transition focus:border-[#18191C] focus:bg-white"
          />
        </div>

        {/* Footer Actions */}
        <div className="mt-6 flex flex-col gap-2.5 border-t border-[#EEF0F4] pt-5 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={() => onSendWhatsApp(lead, "desktop", message)}
            className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#18191C] px-5 py-3 text-xs font-semibold text-white transition hover:bg-[#2A2C32] active:scale-[0.98]"
          >
            <Send className="h-3.5 w-3.5" />
            Send on WhatsApp App
          </button>
          <a
            href={buildWhatsAppWebUrl(lead.whatsappPhone, message)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.preventDefault();
              onSendWhatsApp(lead, "web", message);
            }}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#B8D4F8] px-4 py-3 text-xs font-semibold text-[#18191C] transition hover:bg-[#A4C7F5] active:scale-[0.98]"
            title={buildWhatsAppDesktopUrl(lead.whatsappPhone, message)}
          >
            <Globe className="h-3.5 w-3.5" />
            wa.me Web
          </a>
        </div>
      </aside>
    </div>
  );
}
