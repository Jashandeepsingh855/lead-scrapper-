"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  HelpCircle,
  Key,
  LogOut,
  RefreshCw,
  Smartphone,
  Trash2,
  User,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import type { ApifyKeySummary } from "@/lib/apify";
import {
  fetchLeadsFromSupabase,
  isSupabaseConfigured,
  signOutUser,
} from "@/lib/supabase";
import { readStorageJson, STORAGE_KEYS, writeStorageJson } from "@/lib/storage";

export default function SettingsClient({
  initialUser,
}: {
  initialUser: { id: string; email?: string; fullName?: string };
}) {
  const router = useRouter();
  const [customKeys, setCustomKeys] = useState<string[]>(() =>
    readStorageJson<string[]>(STORAGE_KEYS.apifyKeys, [])
  );
  const [keySummaries, setKeySummaries] = useState<ApifyKeySummary[]>([]);
  const [isRefreshingKeys, setIsRefreshingKeys] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [keyMessage, setKeyMessage] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  const loadKeyAudit = (tokens: string[], refresh = false) => {
    setIsRefreshingKeys(true);
    fetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "audit", customTokens: tokens, refresh }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { keys?: ApifyKeySummary[] } | null) => {
        if (data?.keys) setKeySummaries(data.keys);
      })
      .catch(() => {})
      .finally(() => setIsRefreshingKeys(false));
  };

  useEffect(() => {
    const initial = readStorageJson<string[]>(STORAGE_KEYS.apifyKeys, []);
    Promise.resolve().then(() => loadKeyAudit(initial, false));
  }, []);

  async function handleAddKey(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = newKey.trim();
    if (!trimmed) return;
    setKeyMessage(null);
    const res = await fetch("/api/keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: trimmed }),
    });
    const json = (await res.json()) as { valid?: boolean; error?: string; username?: string };
    if (!json.valid) {
      setKeyMessage(json.error || "Invalid token.");
      return;
    }
    const next = [...customKeys.filter((k) => k !== trimmed), trimmed];
    setCustomKeys(next);
    writeStorageJson(STORAGE_KEYS.apifyKeys, next);
    setNewKey("");
    setKeyMessage(`Verified @${json.username || "account"} and added.`);
    loadKeyAudit(next, true);
  }

  async function handleSync() {
    if (!isSupabaseConfigured) {
      setSyncMessage("Supabase is not configured.");
      return;
    }
    setIsSyncing(true);
    setSyncMessage(null);
    try {
      const rows = await fetchLeadsFromSupabase({ force: true });
      setSyncMessage(
        rows ? `Synced ${rows.length} total leads from Supabase.` : "Could not reach Supabase."
      );
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleSignOut() {
    await signOutUser();
    router.replace("/login");
  }

  return (
    <AppShell userEmail={initialUser.email}>
      <div className="space-y-6">
        <header>
          <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.025em] text-[#1D1D1F] sm:text-[40px]">
            Settings
          </h1>
          <p className="mt-1 text-[15px] text-[#6E6E73]">
            API keys, account, sync, and contact export guides.
          </p>
        </header>

        {/* API Keys Section */}
        <section className="apple-card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Key className="h-5 w-5 text-[#1D1D1F]" />
              <h2 className="text-[20px] font-semibold text-[#1D1D1F]">Apify API Keys</h2>
            </div>
            <button
              type="button"
              onClick={() => loadKeyAudit(customKeys, true)}
              disabled={isRefreshingKeys}
              className="apple-pill inline-flex cursor-pointer items-center gap-1.5 bg-[#F5F5F7] px-3.5 py-1.5 text-[12px] font-medium text-[#1D1D1F] hover:bg-[#E8E8ED] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingKeys ? "animate-spin" : ""}`} />
              Refresh balances
            </button>
          </div>

          <form onSubmit={handleAddKey} className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="apify_api_xxxxxxxxxxxxxxxx"
              className="flex-1 rounded-full border border-[#D2D2D7] bg-[#F5F5F7] px-4 py-2.5 font-mono text-base outline-none focus:border-[#0071E3] focus:bg-white sm:text-[13px]"
            />
            <button
              type="submit"
              className="apple-pill cursor-pointer bg-[#0071E3] px-5 py-2.5 text-[13px] font-medium text-white hover:bg-[#0066CC]"
            >
              Verify &amp; Add
            </button>
          </form>
          {keyMessage && <p className="text-[13px] text-[#0066CC]">{keyMessage}</p>}

          <div className="space-y-2">
            {keySummaries.map((k) => {
              const customIdx =
                k.source === "custom"
                  ? customKeys.findIndex(
                      (ck) =>
                        `${ck.slice(0, 12)}...${ck.slice(-4)}` === k.maskedToken ||
                        `${ck.slice(0, 4)}...${ck.slice(-3)}` === k.maskedToken
                    )
                  : -1;
              return (
                <div
                  key={`${k.source}-${k.index}-${k.maskedToken}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F5F5F7] px-4 py-3 text-[13px]"
                >
                  <div>
                    <p className="font-mono font-semibold text-[#1D1D1F]">{k.maskedToken}</p>
                    <p className="text-[12px] text-[#6E6E73]">
                      {k.username ? `@${k.username}` : k.source} ·{" "}
                      {k.remainingUsd != null ? `$${k.remainingUsd.toFixed(2)} left` : "Unverified"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#1D1D1F]">
                      {k.status.replace("_", " ")}
                    </span>
                    {customIdx >= 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = customKeys.filter((_, i) => i !== customIdx);
                          setCustomKeys(next);
                          writeStorageJson(STORAGE_KEYS.apifyKeys, next);
                          loadKeyAudit(next, false);
                        }}
                        className="cursor-pointer text-[#6E6E73] hover:text-[#C50000]"
                        aria-label="Remove key"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Account & Sync */}
        <section className="apple-card flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F5F5F7] text-[#1D1D1F]">
              <User className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[15px] font-semibold text-[#1D1D1F]">
                {initialUser.fullName || "LeadFlow Account"}
              </p>
              <p className="text-[13px] text-[#6E6E73]">{initialUser.email}</p>
              {syncMessage && <p className="mt-0.5 text-[12px] text-[#0066CC]">{syncMessage}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleSync()}
              disabled={isSyncing}
              className="apple-pill inline-flex cursor-pointer items-center gap-1.5 bg-[#F5F5F7] px-4 py-2 text-[13px] font-medium text-[#1D1D1F] hover:bg-[#E8E8ED]"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`} />
              Sync Supabase
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="apple-pill inline-flex cursor-pointer items-center gap-1.5 bg-[#1D1D1F] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#333336]"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        </section>

        {/* VCF Guide & Help */}
        <section className="apple-card space-y-3 p-6">
          <div className="flex items-center gap-2.5">
            <Smartphone className="h-5 w-5 text-[#1D1D1F]" />
            <h2 className="text-[19px] font-semibold text-[#1D1D1F]">VCF Contact Export Guide</h2>
          </div>
          <ul className="space-y-1.5 text-[14px] text-[#6E6E73]">
            <li><strong className="text-[#1D1D1F]">iPhone:</strong> Tap Export .vcf → Share Sheet → Contacts → Add All Contacts.</li>
            <li><strong className="text-[#1D1D1F]">Mac:</strong> Open the downloaded .vcf file directly in macOS Contacts.</li>
            <li><strong className="text-[#1D1D1F]">Android:</strong> Open with Google Contacts or import at contacts.google.com.</li>
          </ul>
          <div className="flex items-center gap-2 border-t border-[#D2D2D7]/60 pt-3 text-[13px] text-[#6E6E73]">
            <HelpCircle className="h-4 w-4" />
            WhatsApp Outreach and Cold Calling leads stay strictly separated across refreshes and devices.
          </div>
        </section>
      </div>
    </AppShell>
  );
}
