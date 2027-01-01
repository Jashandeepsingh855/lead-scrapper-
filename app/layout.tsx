import type { Metadata, Viewport } from "next";
import { SmoothScrollProvider } from "@/components/SmoothScroll";
import "./globals.css";

export const metadata: Metadata = {
  title: "LeadFlow — WhatsApp Outreach & Cold Calling",
  description:
    "Focused local business lead workspace with completely separate WhatsApp Outreach and Cold Calling workflows.",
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
      <body className="min-h-screen bg-[#F5F5F7] font-sans text-[#1D1D1F] antialiased selection:bg-[#0071E3]/15 selection:text-[#1D1D1F]">
        <SmoothScrollProvider>{children}</SmoothScrollProvider>
      </body>
    </html>
  );
}
