import { requirePageUser } from "@/lib/supabase/server";
import CallLeadsClient from "@/components/CallLeadsClient";

export const dynamic = "force-dynamic";

export default async function CallPage() {
  const user = await requirePageUser();

  return (
    <CallLeadsClient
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
