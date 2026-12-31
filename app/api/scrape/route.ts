import { NextRequest, NextResponse } from "next/server";
import type { ScrapeRequestBody } from "@/lib/types";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import {
  cancelScrapeJob,
  executeTrackedScrape,
  getScrapeJobStatus,
  pollAsyncScrape,
  resolveCandidateEntries,
  startAsyncScrape,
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
  return NextResponse.json(result);
}

export async function POST(request: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthenticatedUser();
    if (errorResponse || !user) return errorResponse!;

    let body: Partial<ScrapeRequestBody> & {
      action?: "start" | "poll" | "cancel";
      runId?: string;
      datasetId?: string;
      activeKeyIndex?: number;
      offset?: number;
      limit?: number;
    };
    try {
      body = (await request.json()) as typeof body;
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON request body.", errorCategory: "invalid_input" },
        { status: 400 }
      );
    }

    if (body.action === "start") {
      const result = await startAsyncScrape(body, user.id, {
        signal: request.signal,
      });
      return NextResponse.json(
        { ...result.body, done: result.done },
        { status: result.status }
      );
    }

    if (body.action === "poll") {
      if (!body.jobId || !body.runId || !body.datasetId) {
        return NextResponse.json(
          { error: "jobId, runId, and datasetId are required for polling.", errorCategory: "invalid_input" },
          { status: 400 }
        );
      }
      const result = await pollAsyncScrape(
        {
          jobId: body.jobId,
          runId: body.runId,
          datasetId: body.datasetId,
          activeKeyIndex: typeof body.activeKeyIndex === "number" ? body.activeKeyIndex : 0,
          offset: typeof body.offset === "number" ? body.offset : 0,
          limit: typeof body.limit === "number" ? body.limit : undefined,
          searchQuery: body.searchQuery,
          maxResults: body.maxResults,
          customApiTokens: body.customApiTokens,
          websiteFilter: body.websiteFilter,
          minStars: body.minStars,
          minReviews: body.minReviews,
        },
        user.id
      );
      return NextResponse.json(
        { ...result.body, done: result.done, runStatus: result.runStatus },
        { status: result.status }
      );
    }

    if (body.action === "cancel") {
      let abortedRemote = false;
      if (body.jobId) {
        const res = await cancelScrapeJob(body.jobId, user.id);
        abortedRemote = res.abortedRemote;
      }
      if (!abortedRemote && body.runId) {
        const entries = resolveCandidateEntries(body.customApiTokens);
        const token = entries[typeof body.activeKeyIndex === "number" ? body.activeKeyIndex : 0]?.token;
        if (token) {
          const abortRes = await fetch(
            `https://api.apify.com/v2/actor-runs/${encodeURIComponent(body.runId)}/abort?token=${encodeURIComponent(token)}`,
            { method: "POST", cache: "no-store", signal: AbortSignal.timeout(5000) }
          ).catch(() => null);
          abortedRemote = Boolean(abortRes?.ok);
        }
      }
      return NextResponse.json({ found: true, abortedRemote, status: "CANCELLED" });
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
