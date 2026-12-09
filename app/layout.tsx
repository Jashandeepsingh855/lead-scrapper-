import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Geist_Mono } from "next/font/google";
import { SmoothScrollProvider } from "@/components/SmoothScroll";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const geistMono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "LeadFlow | Local Lead Generation & Outreach Dashboard",
  description:
    "Local business lead scraper and WhatsApp outreach dashboard with Apify multi-key rotation, dual VCF contact export, and live Supabase sync.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "LeadFlow",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${plusJakarta.variable} ${geistMono.variable} min-h-screen bg-[#B2B5B8] font-sans text-[#1D1E22] antialiased selection:bg-[#F7D774] selection:text-[#1D1E22]`}
      >
        <SmoothScrollProvider>{children}</SmoothScrollProvider>
      </body>
    </html>
  );
}
