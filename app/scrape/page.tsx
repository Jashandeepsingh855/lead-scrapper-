import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function ScrapeRedirectPage() {
  redirect("/whatsapp?scrape=1");
}
