"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, MessageCircle, PhoneCall, Plus } from "lucide-react";
import AppShell from "@/components/AppShell";
import type { CRMLead } from "@/lib/crm-types";
import { filterLeadsByChannel, getCallOutcome, isCallLead, isWhatsAppLead } from "@/lib/crm";
import {
  fetchLeadsFromSupabase,
  getCachedMemoryLeads,
  isSupabaseConfigured,
} from "@/lib/supabase";
import { readStorageJson, STORAGE_KEYS } from "@/lib/storage";

function isTodayIso(iso?: string): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function leadPhoneKey(lead: CRMLead): string {
  const digits = (lead._whatsappPhone || lead.contact || "").replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return digits || lead.id;
}

export default function OverviewClient({
  initialUser,
}: {
  initialUser: { id: string; email?: string; fullName?: string };
}) {
  const [waLeads, setWaLeads] = useState<CRMLead[]>(() => {
    const mem = getCachedMemoryLeads();
    if (mem) return filterLeadsByChannel(mem, "whatsapp");
    return readStorageJson<CRMLead[]>(STORAGE_KEYS.leads, []).filter(isWhatsAppLead);
  });
  const [callLeads, setCallLeads] = useState<CRMLead[]>(() => {
    const mem = getCachedMemoryLeads();
    if (mem) return filterLeadsByChannel(mem, "call");
    return readStorageJson<CRMLead[]>(STORAGE_KEYS.callLeads, []).filter(isCallLead);
  });

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    fetchLeadsFromSupabase()
      .then((rows) => {
        if (!active || !rows) return;
        setWaLeads(filterLeadsByChannel(rows, "whatsapp"));
        setCallLeads(filterLeadsByChannel(rows, "call"));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const stats = useMemo(() => {
    const waTotalKeys = new Set<string>();
    const waSentKeys = new Set<string>();
    const waReplyKeys = new Set<string>();
    const waSentTodayKeys = new Set<string>();

    for (const l of waLeads) {
      const k = leadPhoneKey(l);
      waTotalKeys.add(k);
      if (l.msg_sent) {
        waSentKeys.add(k);
        if (isTodayIso(l.msg_sent_at)) waSentTodayKeys.add(k);
      }
      if (l.replied) waReplyKeys.add(k);
    }

    const callTotalKeys = new Set<string>();
    const callsDoneKeys = new Set<string>();
    const callbacksKeys = new Set<string>();
    const callsTodayKeys = new Set<string>();

    for (const l of callLeads) {
      const k = leadPhoneKey(l);
      callTotalKeys.add(k);
      if (l.msg_sent) {
        callsDoneKeys.add(k);
        if (isTodayIso(l.msg_sent_at)) callsTodayKeys.add(k);
      }
      const o = getCallOutcome(l);
      if (o === "callback" || o === "interested") callbacksKeys.add(k);
    }

    return {
      waTotal: waTotalKeys.size,
      waSent: waSentKeys.size,
      waReplies: waReplyKeys.size,
      callTotal: callTotalKeys.size,
      callsDone: callsDoneKeys.size,
      callbacksDue: callbacksKeys.size,
      waSentToday: waSentTodayKeys.size,
      callsToday: callsTodayKeys.size,
    };
  }, [waLeads, callLeads]);

  const hasAnyLeads = stats.waTotal > 0 || stats.callTotal > 0;

  return (
    <AppShell userEmail={initialUser.email}>
      <div className="space-y-8">
        {/* Header */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.025em] text-[#1D1D1F] sm:text-[40px]">
              Overview
            </h1>
            <p className="mt-1 text-[15px] text-[#6E6E73]">
              Two separate workflows. Zero mixed leads.
            </p>
          </div>
          <Link
            href="/whatsapp?scrape=1"
            prefetch={true}
            className="apple-pill inline-flex h-10 items-center justify-center gap-1.5 bg-[#0071E3] px-5 text-[14px] font-medium text-white hover:bg-[#0066CC]"
          >
            <Plus className="h-4 w-4" />
            Start scraping
          </Link>
        </header>

        {/* Empty State Banner when workspace is brand new */}
        {!hasAnyLeads && (
          <section className="apple-card px-6 py-10 text-center sm:px-10">
            <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
              Start scraping to build your outreach list
            </h2>
            <p className="mx-auto mt-2 max-w-md text-[15px] text-[#6E6E73]">
              Choose WhatsApp Outreach for messaging shops, or Cold Calling for direct phone calls.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/whatsapp"
                prefetch={true}
                className="apple-pill inline-flex h-10 items-center gap-2 bg-[#1D1D1F] px-5 text-[14px] font-medium text-white hover:bg-[#333336]"
              >
                <MessageCircle className="h-4 w-4" />
                Open WhatsApp Outreach
              </Link>
              <Link
                href="/call"
                prefetch={true}
                className="apple-pill inline-flex h-10 items-center gap-2 bg-[#E8E8ED] px-5 text-[14px] font-medium text-[#1D1D1F] hover:bg-[#D2D2D7]"
              >
                <PhoneCall className="h-4 w-4" />
                Open Cold Calling
              </Link>
            </div>
          </section>
        )}

        {/* Two Workflow Cards Side-by-Side */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {/* WhatsApp Outreach Card */}
          <section className="apple-card flex flex-col justify-between p-6 sm:p-7">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E9F7EF] text-[#03A10E]">
                    <MessageCircle className="h-[18px] w-[18px]" />
                  </span>
                  <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
                    WhatsApp Outreach
                  </h2>
                </div>
                <span className="rounded-full bg-[#F5F5F7] px-3 py-1 text-[11px] font-semibold text-[#6E6E73]">
                  WhatsApp
                </span>
              </div>

              {stats.waTotal === 0 ? (
                <p className="mt-6 text-[15px] text-[#6E6E73]">No WhatsApp leads yet</p>
              ) : (
                <div className="mt-6 grid grid-cols-3 gap-3">
                  <div>
                    <p className="text-[12px] text-[#6E6E73]">Leads</p>
                    <p className="mt-1 text-[28px] font-semibold tracking-[-0.02em] text-[#1D1D1F] tabular-nums">
                      {stats.waTotal}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-[#6E6E73]">Sent</p>
                    <p className="mt-1 text-[28px] font-semibold tracking-[-0.02em] text-[#1D1D1F] tabular-nums">
                      {stats.waSent}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-[#6E6E73]">Replies</p>
                    <p className="mt-1 text-[28px] font-semibold tracking-[-0.02em] text-[#03A10E] tabular-nums">
                      {stats.waReplies}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-7">
              <Link
                href="/whatsapp"
                prefetch={true}
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#0066CC] hover:underline"
              >
                Open WhatsApp Outreach
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </section>

          {/* Cold Calling Card */}
          <section className="apple-card flex flex-col justify-between p-6 sm:p-7">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E8F2FC] text-[#0071E3]">
                    <PhoneCall className="h-[18px] w-[18px]" />
                  </span>
                  <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
                    Cold Calling
                  </h2>
                </div>
                <span className="rounded-full bg-[#F5F5F7] px-3 py-1 text-[11px] font-semibold text-[#6E6E73]">
                  Calling
                </span>
              </div>

              {stats.callTotal === 0 ? (
                <p className="mt-6 text-[15px] text-[#6E6E73]">No calling leads yet</p>
              ) : (
                <div className="mt-6 grid grid-cols-3 gap-3">
                  <div>
                    <p className="text-[12px] text-[#6E6E73]">Leads</p>
                    <p className="mt-1 text-[28px] font-semibold tracking-[-0.02em] text-[#1D1D1F] tabular-nums">
                      {stats.callTotal}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-[#6E6E73]">Called</p>
                    <p className="mt-1 text-[28px] font-semibold tracking-[-0.02em] text-[#1D1D1F] tabular-nums">
                      {stats.callsDone}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-[#6E6E73]">Callbacks</p>
                    <p className="mt-1 text-[28px] font-semibold tracking-[-0.02em] text-[#0071E3] tabular-nums">
                      {stats.callbacksDue}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-7">
              <Link
                href="/call"
                prefetch={true}
                className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#0066CC] hover:underline"
              >
                Open Cold Calling
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </section>
        </div>

        {/* Today's Activity */}
        <section className="apple-card p-6 sm:p-7">
          <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#1D1D1F]">
            Today&apos;s activity
          </h2>
          <div className="mt-4 grid grid-cols-2 gap-4 sm:max-w-md">
            <div className="rounded-2xl bg-[#F5F5F7] px-4 py-3.5">
              <p className="text-[12px] text-[#6E6E73]">WhatsApp sent today</p>
              <p className="mt-1 text-[24px] font-semibold text-[#1D1D1F] tabular-nums">
                {stats.waSentToday}
              </p>
            </div>
            <div className="rounded-2xl bg-[#F5F5F7] px-4 py-3.5">
              <p className="text-[12px] text-[#6E6E73]">Calls completed today</p>
              <p className="mt-1 text-[24px] font-semibold text-[#1D1D1F] tabular-nums">
                {stats.callsToday}
              </p>
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
