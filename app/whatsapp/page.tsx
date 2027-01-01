import { requirePageUser } from "@/lib/supabase/server";
import WhatsAppOutreachClient from "@/components/WhatsAppOutreachClient";

export const dynamic = "force-dynamic";

export default async function WhatsAppPage() {
  const user = await requirePageUser();

  return (
    <WhatsAppOutreachClient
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
