import { requirePageUser } from "@/lib/supabase/server";
import LeadDashboardClient from "@/components/LeadDashboardClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await requirePageUser();

  return (
    <LeadDashboardClient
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
