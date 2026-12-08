import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const { errorResponse } = await requireAuthenticatedUser();
  if (errorResponse) return errorResponse;

  try {
    const formData = await request.formData();
    const rawContent = formData.get("content");
    const rawFilename = formData.get("filename");

    if (typeof rawContent !== "string" || !rawContent.trim()) {
      return NextResponse.json({ error: "Missing vCard content." }, { status: 400 });
    }

    const safeFilename =
      (typeof rawFilename === "string" ? rawFilename : "leads-contacts.vcf")
        .replace(/[^a-zA-Z0-9._-]/g, "-")
        .replace(/^-+/, "") || "leads-contacts.vcf";

    const finalFilename = safeFilename.endsWith(".vcf")
      ? safeFilename
      : `${safeFilename}.vcf`;

    return new NextResponse(rawContent, {
      status: 200,
      headers: {
        "Content-Type": "text/vcard; charset=utf-8",
        "Content-Disposition": `attachment; filename="${finalFilename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Failed to export .vcf file." }, { status: 500 });
  }
}
