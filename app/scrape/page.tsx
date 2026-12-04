import { requirePageUser } from "@/lib/supabase/server";
import ScrapeLeadsClient from "@/components/ScrapeLeadsClient";

export const dynamic = "force-dynamic";

export default async function ScrapePage() {
  const user = await requirePageUser();

  return (
    <ScrapeLeadsClient
      initialUser={{
        id: user.id,
        email: user.email,
        fullName:
          typeof user.user_metadata?.full_name === "string"
            ? user.user_metadata.full_name
            : undefined,
      }}
    />
  );
}
