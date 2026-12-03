import type { Metadata } from "next";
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
    "Neo-fintech local business lead scraper and WhatsApp outreach dashboard with Apify multi-key rotation, dual VCF contact export, and live Google Sheets sync.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${plusJakarta.variable} ${geistMono.variable} min-h-screen bg-[#18191C] font-sans text-[#18191C] antialiased selection:bg-[#B8D4F8] selection:text-[#18191C]`}
      >
        <SmoothScrollProvider>{children}</SmoothScrollProvider>
      </body>
    </html>
  );
}
