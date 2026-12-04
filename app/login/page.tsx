"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail } from "lucide-react";
import { isSupabaseConfigured, signInWithEmail } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!isSupabaseConfigured) {
      setErrorMsg(
        "Supabase key is not set yet. Add NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to .env.local and restart the server."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await signInWithEmail(email, password);
      if (res.error || !res.user) {
        setErrorMsg(res.error || "Invalid email or password.");
        return;
      }
      router.replace("/");
      router.refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[#18191C] p-4 sm:p-6">
      <div className="w-full max-w-md rounded-[28px] bg-white p-7 text-[#18191C] shadow-[0_24px_70px_-15px_rgba(0,0,0,0.45)] sm:p-9">
        {/* Brand Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F7F3E8] shadow-xs">
              <span className="flex items-center -space-x-1.5" aria-hidden="true">
                <span className="h-4 w-4 rounded-full bg-[#F5C954]" />
                <span className="h-4 w-4 rounded-full bg-[#18191C]" />
              </span>
            </span>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-[#18191C]">
                LeadFlow CRM
              </h1>
              <p className="text-[11px] font-medium text-slate-400">
                Agency Lead Generation Workspace
              </p>
            </div>
          </div>

          <span className="rounded-full bg-[#F4F5F7] px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Auth
          </span>
        </div>

        <div className="mt-7">
          <h2 className="text-2xl font-extrabold tracking-tight text-[#18191C]">
            Sign in to continue
          </h2>
          <p className="mt-1 text-xs font-medium text-slate-500">
            Enter your Supabase Auth credentials to access leads, outreach batches, and analytics.
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div className="mt-5 flex items-start gap-2 rounded-2xl bg-[#FAF4E6] px-3.5 py-3 text-xs font-medium text-[#78350F]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Set <code className="font-mono font-bold">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in{" "}
              <code className="font-mono font-bold">.env.local</code> and restart{" "}
              <code className="font-mono font-bold">npm run dev</code> before signing in.
            </span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-3 text-xs font-semibold text-rose-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-xs font-bold text-[#18191C]">
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-email"
                type="email"
                required
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@agency.com"
                className="w-full rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] py-3 pr-3.5 pl-10 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-xs font-bold text-[#18191C]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-2xl border border-[#E5E7EB] bg-[#F8F9FB] py-3 pr-10 pl-10 text-base font-medium text-[#18191C] placeholder-slate-400 outline-none transition focus:border-[#18191C] focus:bg-white sm:text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-[#18191C]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#18191C] py-3.5 text-xs font-bold text-white transition hover:bg-[#2A2C32] active:scale-[0.99] disabled:opacity-50"
          >
            <span>{isSubmitting ? "Signing in..." : "Sign In"}</span>
            {!isSubmitting && <ArrowRight className="h-4 w-4 text-[#F7F3E8]" />}
          </button>
        </form>

        <p className="mt-6 border-t border-[#F1F3F5] pt-4 text-center text-[11px] font-medium text-slate-400">
          Private workspace access · Users are managed in Supabase Auth → Users
        </p>
      </div>
    </div>
  );
}
