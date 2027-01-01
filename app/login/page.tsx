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
    <div className="flex min-h-screen w-full items-center justify-center bg-[#F5F5F7] p-4 sm:p-6">
      <div className="apple-card w-full max-w-md p-7 text-[#1D1D1F] sm:p-9">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#1D1D1F]"
            >
              <span className="h-3 w-3 rounded-full bg-white" />
            </span>
            <div>
              <h1 className="text-[17px] font-semibold tracking-[-0.02em] text-[#1D1D1F]">
                LeadFlow
              </h1>
              <p className="text-[12px] text-[#6E6E73]">WhatsApp Outreach &amp; Cold Calling</p>
            </div>
          </div>

          <span className="rounded-full bg-[#F5F5F7] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6E6E73]">
            Sign In
          </span>
        </div>

        <div className="mt-8">
          <h2 className="text-[28px] font-semibold leading-tight tracking-[-0.025em] text-[#1D1D1F]">
            Welcome back.
          </h2>
          <p className="mt-1.5 text-[14px] text-[#6E6E73]">
            Sign in to access your WhatsApp Outreach and Cold Calling workspaces.
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div className="mt-5 flex items-start gap-2 rounded-2xl bg-[#FFF9F4] px-3.5 py-3 text-[12px] font-medium text-[#B64400]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Set <code className="font-mono font-semibold">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in{" "}
              <code className="font-mono font-semibold">.env.local</code> and restart the server.
            </span>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2 rounded-2xl bg-[#FFF2F2] px-3.5 py-3 text-[13px] font-medium text-[#C50000]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-[12px] font-medium text-[#424245]">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6E6E73]" />
              <input
                id="login-email"
                type="email"
                required
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@agency.com"
                className="w-full rounded-2xl border border-[#D2D2D7] bg-[#F5F5F7] py-3 pr-3.5 pl-10 text-base text-[#1D1D1F] placeholder-[#86868B] outline-none transition focus:border-[#0071E3] focus:bg-white sm:text-[14px]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-[12px] font-medium text-[#424245]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6E6E73]" />
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full rounded-2xl border border-[#D2D2D7] bg-[#F5F5F7] py-3 pr-10 pl-10 text-base text-[#1D1D1F] placeholder-[#86868B] outline-none transition focus:border-[#0071E3] focus:bg-white sm:text-[14px]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-[#6E6E73] hover:text-[#1D1D1F]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="apple-pill mt-2 inline-flex w-full cursor-pointer items-center justify-center gap-2 bg-[#0071E3] py-3.5 text-[14px] font-medium text-white hover:bg-[#0066CC] active:scale-[0.99] disabled:opacity-50"
          >
            <span>{isSubmitting ? "Signing in..." : "Sign In"}</span>
            {!isSubmitting && <ArrowRight className="h-4 w-4" />}
          </button>
        </form>

        <p className="mt-6 border-t border-[#D2D2D7]/55 pt-4 text-center text-[11px] text-[#6E6E73]">
          Private workspace access · Managed in Supabase Auth
        </p>
      </div>
    </div>
  );
}
