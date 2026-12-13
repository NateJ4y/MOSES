import { NextResponse } from "next/server";
import { buildMosesContext, generateMosesResponse, MOSES_COLLECTION_NAMES, selectRelevantCollections } from "@/lib/ai";
import { isSkeemRelated, summariseSkeemPipeline, type OutreachRecord, type SkeemLeadLike } from "@/lib/skeem";
import {
  dbConfigured,
  resolveWorkspaceForUser,
  getAuthenticatedUser,
  getWorkspaceMembership,
  listRecords,
  WorkspaceAuthorizationError,
  isSameOriginRequest
} from "@/lib/db/server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ error: 'Cross-origin request rejected.' }, { status: 403 });
  try {
    const user = await getAuthenticatedUser();
    if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    if (!dbConfigured) return NextResponse.json({ error: "Database is not connected." }, { status: 503 });

    const workspaceId = await resolveWorkspaceForUser(user.id);
    const membership = await getWorkspaceMembership(user.id, workspaceId);
    if (!membership) throw new WorkspaceAuthorizationError("You do not have access to this workspace.");

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "A valid chat payload is required." }, { status: 400 });
    }

    const payload = body as Record<string, unknown>;
    const message = typeof payload.message === "string" ? payload.message.trim() : "";
    if (!message) return NextResponse.json({ error: "Message is required." }, { status: 400 });
    if (message.length > 8000) return NextResponse.json({ error: "Message must be 8,000 characters or fewer." }, { status: 413 });

    // Never trust business records supplied by the browser. Select only the
    // collections relevant to this command, then retrieve them server-side.
    // Unselected collections remain explicitly "not_queried", not "empty".
    const requestedSection = typeof payload.activeSection === "string" ? payload.activeSection.slice(0, 40) : "COMMAND";
    const selectedCollections = selectRelevantCollections(message, requestedSection);
    const activeRecords = (collection: string, records: unknown[]) =>
      ['leads', 'projects', 'tasks'].includes(collection)
        ? records.filter(record => record && typeof record === 'object' && !(record as Record<string, unknown>).archivedAt &&
            (collection !== 'tasks' || (record as Record<string, unknown>).status !== 'ARCHIVED'))
        : records;
    const collectionReads = await Promise.allSettled(
      selectedCollections.map((collection) => listRecords(collection, workspaceId, collection === "messages" ? 21 : 26))
    );
    const collections = Object.fromEntries(
      selectedCollections.map((collection, index) => {
        const result = collectionReads[index];
        return [collection, result.status === "fulfilled"
          ? { records: activeRecords(collection, result.value) }
          : { error: true }];
      })
    );

    // SKEEM cadence maths needs the FULL lead and outreach history, not the short
    // preview used for prompt context, so it is read separately and summarised
    // server-side. If either read fails the AI is told it is unavailable.
    let skeem: Parameters<typeof buildMosesContext>[0]["skeem"];
    if (isSkeemRelated(message, requestedSection)) {
      const [leadRead, outreachRead] = await Promise.allSettled([
        listRecords("leads", workspaceId, 500),
        listRecords("outreach", workspaceId, 500)
      ]);
      if (leadRead.status === "fulfilled" && outreachRead.status === "fulfilled") {
        const digest = summariseSkeemPipeline(activeRecords('leads', leadRead.value) as SkeemLeadLike[], outreachRead.value as OutreachRecord[]);
        const capped = leadRead.value.length >= 500 || outreachRead.value.length >= 500;
        skeem = capped ? { ...digest, note: digest.note + " Warning: record limit reached; the digest may be incomplete." } : digest;
      } else {
        skeem = { status: "unavailable", reason: "Lead or outreach records could not be read, so SKEEM cadence status is unknown. Do not assume it." };
      }
    }

    const context = buildMosesContext({ activeSection: requestedSection, collections, skeem });
    const profileName = typeof user.user_metadata?.moses_name === 'string' ? user.user_metadata.moses_name.trim().slice(0, 40) : '';
    const result = await generateMosesResponse(message, context, profileName);
    const contextDiagnostics = {
      ...context.system,
      queriedCollections: selectedCollections,
      collections: Object.fromEntries(
        MOSES_COLLECTION_NAMES.map((collection) => {
          const snapshot = context.collections[collection];
          return [collection, {
            status: snapshot.status,
            count: snapshot.count,
            fetchedCount: snapshot.fetchedCount,
            truncated: snapshot.truncated,
          }];
        })
      ),
    };
    return NextResponse.json({ ...result, contextDiagnostics }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    console.error("MOSES Chat API error:", error);
    return NextResponse.json({
      reply: "MOSES Core could not process the command. No unverified answer was fabricated.",
      provider: "groq",
      model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
      status: "ERROR",
      timestamp: new Date().toISOString()
    }, { status: 500 });
  }
}
