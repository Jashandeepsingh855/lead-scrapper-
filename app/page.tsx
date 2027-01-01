import { requirePageUser } from "@/lib/supabase/server";
import OverviewClient from "@/components/OverviewClient";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await requirePageUser();

  return (
    <OverviewClient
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
