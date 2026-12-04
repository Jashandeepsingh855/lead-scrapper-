"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User,
  X,
} from "lucide-react";
import {
  isSupabaseConfigured,
  signInWithEmail,
  signUpWithEmail,
  type SupabaseAuthUser,
} from "@/lib/supabase";

interface AuthModalProps {
  open: boolean;
  canDismiss?: boolean;
  onClose: () => void;
  onAuthenticated: (user: SupabaseAuthUser) => void;
}

export default function AuthModal({
  open,
  canDismiss = true,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!isSupabaseConfigured) {
      setErrorMsg(
        "Paste your NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY into .env.local and restart the server to activate cloud login."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === "signin") {
        const res = await signInWithEmail(email, password);
        if (res.error || !res.user) {
          setErrorMsg(res.error || "Invalid email or password.");
          return;
        }
        onAuthenticated(res.user);
      } else {
        const res = await signUpWithEmail(email, password, fullName);
        if (res.error) {
          setErrorMsg(res.error);
          return;
        }
        if (res.needsEmailConfirmation) {
          setInfoMsg(
            "Account created! Check your inbox for the confirmation link, then sign in here."
          );
          setMode("signin");
          return;
        }
        if (res.user) {
          onAuthenticated(res.user);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#B2B5B8]/85 p-3 backdrop-blur-xs sm:p-6">
      {canDismiss && (
        <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      )}

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        data-lenis-prevent
        className="relative z-10 grid max-h-[92vh] w-full max-w-3xl grid-cols-1 overflow-y-auto rounded-[26px] bg-white text-[#1D1E22] shadow-[0_24px_70px_-15px_rgba(18,22,28,0.28)] sm:rounded-[30px] md:grid-cols-12"
      >
        {/* Left Studio Info Column */}
        <div className="flex flex-col justify-between gap-6 border-b border-[#ECEEF2] bg-[#F7F8F9] p-6 md:col-span-5 md:border-r md:border-b-0 md:p-7">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="flex items-center -space-x-1.5" aria-hidden="true">
                <span className="h-5 w-5 rounded-full bg-[#F5C954]" />
                <span className="h-5 w-5 rounded-full bg-[#1D1E22]" />
              </span>
              <span className="text-base font-extrabold tracking-tight text-[#1D1E22]">
                LeadFlow
              </span>
            </div>

            <h2 className="mt-5 text-xl font-bold leading-snug tracking-tight text-[#1D1E22]">
              Your private agency outreach workspace.
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">
              Sign in to keep your scraped leads, WhatsApp offer presets, follow-up radar, and quotes synced cleanly across sessions.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 md:grid-cols-1 md:gap-2.5">
            <div className="rounded-2xl bg-[#F7D774] p-3">
              <p className="text-[10px] font-semibold text-[#3B3010]">Database</p>
              <p className="mt-0.5 text-xs font-bold text-[#1D1E22]">Per-User RLS</p>
            </div>
            <div className="rounded-2xl bg-[#CEDCEB] p-3">
              <p className="text-[10px] font-semibold text-[#2A3746]">Sync</p>
              <p className="mt-0.5 text-xs font-bold text-[#1D1E22]">Persistent Login</p>
            </div>
            <div className="rounded-2xl bg-[#E2D8EB] p-3">
              <p className="text-[10px] font-semibold text-[#392D47]">Exports</p>
              <p className="mt-0.5 text-xs font-bold text-[#1D1E22]">.vcf + CSV</p>
            </div>
          </div>
        </div>

        {/* Right Form Column */}
        <div className="flex flex-col justify-between p-6 md:col-span-7 md:p-8">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded-full bg-[#F3F4F6] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode("signin");
                    setErrorMsg(null);
                  }}
                  className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold transition ${
                    mode === "signin"
                      ? "bg-[#1D1E22] text-white shadow-xs"
                      : "text-slate-500 hover:text-[#1D1E22]"
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("signup");
                    setErrorMsg(null);
                  }}
                  className={`cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold transition ${
                    mode === "signup"
                      ? "bg-[#1D1E22] text-white shadow-xs"
                      : "text-slate-500 hover:text-[#1D1E22]"
                  }`}
                >
                  Sign Up
                </button>
              </div>

              {canDismiss && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close login modal"
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-[#F3F4F6] text-[#1D1E22] transition hover:bg-[#E7E9EE]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="mt-5">
              <h3 id="auth-modal-title" className="text-lg font-bold text-[#1D1E22]">
                {mode === "signin" ? "Welcome back" : "Create your LeadFlow account"}
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                {mode === "signin"
                  ? "Enter your email and password to stay signed in."
                  : "Sign up once to store your leads & presets in Supabase."}
              </p>
            </div>

            {!isSupabaseConfigured && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl bg-[#F7D774]/40 px-3.5 py-2.5 text-[11px] font-medium text-[#3B3010]">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Supabase publishable key is not set yet in <code>.env.local</code>. You can continue in local mode below or add the key to enable login.
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl bg-[#E9F7EF] px-3.5 py-2.5 text-xs font-medium text-[#14532D]">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{infoMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
              {mode === "signup" && (
                <div className="space-y-1">
                  <label htmlFor="auth-fullname" className="block text-xs font-semibold text-[#1D1E22]">
                    Full Name / Agency Name
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="auth-fullname"
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your name or agency"
                      autoComplete="name"
                      className="w-full rounded-2xl border border-[#E5E7EB] bg-[#FAFBFB] py-2.5 pr-3.5 pl-10 text-sm text-[#1D1E22] placeholder-slate-400 outline-none transition focus:border-[#1D1E22] focus:bg-white"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label htmlFor="auth-email" className="block text-xs font-semibold text-[#1D1E22]">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@agency.com"
                    autoComplete="email"
                    className="w-full rounded-2xl border border-[#E5E7EB] bg-[#FAFBFB] py-2.5 pr-3.5 pl-10 text-sm text-[#1D1E22] placeholder-slate-400 outline-none transition focus:border-[#1D1E22] focus:bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="auth-password" className="block text-xs font-semibold text-[#1D1E22]">
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    className="w-full rounded-2xl border border-[#E5E7EB] bg-[#FAFBFB] py-2.5 pr-10 pl-10 text-sm text-[#1D1E22] placeholder-slate-400 outline-none transition focus:border-[#1D1E22] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-[#1D1E22]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="mt-2 w-full cursor-pointer rounded-full bg-[#222428] py-3 text-xs font-bold text-white transition hover:bg-[#141518] active:scale-[0.99] disabled:opacity-50"
              >
                {isSubmitting
                  ? mode === "signin"
                    ? "Signing in..."
                    : "Creating account..."
                  : mode === "signin"
                  ? "Sign In & Continue"
                  : "Create Account & Continue"}
              </button>
            </form>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECEEF2] pt-4 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode(mode === "signin" ? "signup" : "signin");
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="cursor-pointer font-semibold text-slate-500 hover:text-[#1D1E22]"
            >
              {mode === "signin" ? "Need an account? Sign up" : "Already have an account? Sign in"}
            </button>

            {canDismiss && (
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer font-semibold text-slate-400 hover:text-[#1D1E22]"
              >
                Continue in Local Mode →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
