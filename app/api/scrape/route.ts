import { NextRequest, NextResponse } from "next/server";
import type { ScrapeRequestBody } from "@/lib/types";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import {
  cancelScrapeJob,
  executeTrackedScrape,
  getScrapeJobStatus,
} from "@/lib/scrape-engine";

export const maxDuration = 300;

export async function GET(request: NextRequest) {
  const { user, errorResponse } = await requireAuthenticatedUser();
  if (errorResponse || !user) return errorResponse!;

  const jobId = request.nextUrl.searchParams.get("jobId")?.trim();
  if (!jobId) {
    return NextResponse.json({ error: "jobId query parameter is required." }, { status: 400 });
  }

  const job = getScrapeJobStatus(jobId, user.id);
  if (!job) {
    return NextResponse.json({ error: "Active job not found." }, { status: 404 });
  }

  return NextResponse.json({ job });
}

export async function DELETE(request: NextRequest) {
  const { user, errorResponse } = await requireAuthenticatedUser();
  if (errorResponse || !user) return errorResponse!;

  const jobId = request.nextUrl.searchParams.get("jobId")?.trim();
  if (!jobId) {
    return NextResponse.json({ error: "jobId query parameter is required." }, { status: 400 });
  }

  const result = await cancelScrapeJob(jobId, user.id);
  if (!result.found) {
    return NextResponse.json({ error: "Active job not found." }, { status: 404 });
  }

  return NextResponse.json(result);
}

export async function POST(request: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthenticatedUser();
    if (errorResponse || !user) return errorResponse!;

    let body: Partial<ScrapeRequestBody>;
    try {
      body = (await request.json()) as Partial<ScrapeRequestBody>;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body.", errorCategory: "invalid_input" },
        { status: 400 }
      );
    }

    const result = await executeTrackedScrape(body, user.id, {
      signal: request.signal,
    });

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Unexpected scraper failure.",
        errorCategory: "unknown",
      },
      { status: 500 }
    );
  }
}
