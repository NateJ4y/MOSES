import { NextResponse } from "next/server";
import { buildMosesContext, generateMosesResponse, MOSES_COLLECTION_NAMES, selectRelevantCollections } from "@/lib/ai";
import { selectPrimaryCollections } from '../../../lib/ai/context';
import { retrieveWorkspaceContext, usableWorkspaceRecord } from '../../../lib/ai/workspace-retrieval';
import { buildLeadPriorities, compareLeadPriority, earliestOpenCalendarDates, nearbyBrowserCalendarDate } from '../../../lib/lead-priority';
import { commandPromptThread } from '../../../lib/command-chats';
import type { Lead } from '../../../types';
import { isSkeemRelated, summariseSkeemPipeline, type OutreachRecord, type SkeemLeadLike } from "../../../lib/skeem";
import {
  dbConfigured,
  resolveWorkspaceForUser,
  getAuthenticatedUser,
  getWorkspaceMembership,
  listRecords,
  listOpenPipelineFollowUps,
  listCommandMessages,
  searchWorkspaceRecords,
  getWorkspaceDisplayName,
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

    // Workspace identity always comes from the authenticated server session.
    // Retrieval only previews relevant records; it never sends a whole database to the provider.
    const requestedSection = typeof payload.activeSection === "string" ? payload.activeSection.slice(0, 40) : "COMMAND";
    const threadId = commandPromptThread(payload.threadId, true);
    const selectedCollections = [...new Set([...selectRelevantCollections(message, requestedSection), 'messages' as const])];
    const primary = selectPrimaryCollections(message, requestedSection);
    const deadline = AbortSignal.timeout(9000);
    const [collections, workspaceName] = await Promise.all([
      retrieveWorkspaceContext({
        message, collections: selectedCollections, primary: new Set(primary), userId: user.id,
        read: (collection, limit) => collection === 'messages' ? listCommandMessages(workspaceId, user.id, threadId, limit, deadline) : listRecords(collection, workspaceId, limit, deadline),
        search: (collection, terms, limit) => (collection === 'messages' || deadline.aborted) ? Promise.resolve([]) : searchWorkspaceRecords(collection, workspaceId, terms, limit),
      }),
      getWorkspaceDisplayName(workspaceId).catch(() => null),
    ]);

    // SKEEM cadence maths needs the FULL lead and outreach history, not the short
    // preview used for prompt context, so it is read separately and summarised
    // server-side. If either read fails the AI is told it is unavailable.
    let skeem: Parameters<typeof buildMosesContext>[0]["skeem"];
    if (isSkeemRelated(message, requestedSection)) {
      const [leadRead, outreachRead, calendarRead] = await Promise.allSettled([
        listRecords("leads", workspaceId, 500, deadline),
        listRecords("outreach", workspaceId, 500, deadline),
        listOpenPipelineFollowUps(workspaceId, deadline)
      ]);
      if (leadRead.status === "fulfilled" && outreachRead.status === "fulfilled") {
        const active = leadRead.value.filter(row => usableWorkspaceRecord('leads', row, user.id)) as Lead[];
        const history = outreachRead.value as OutreachRecord[];
        const calendarDates = calendarRead.status === "fulfilled" ? earliestOpenCalendarDates(calendarRead.value) : undefined;
        const priorities = buildLeadPriorities(active, history, nearbyBrowserCalendarDate(payload.calendarDate), calendarDates);
        const digest = summariseSkeemPipeline(active as SkeemLeadLike[], history, undefined, {
          compareLeads: (a, b) => compareLeadPriority(priorities.get(a.leadId), priorities.get(b.leadId)),
        });
        digest.leads = digest.leads.map(lead => {
          const priority = priorities.get(lead.leadId);
          return { ...lead, salesPriority: priority && { label: priority.label, reason: priority.reason, nextStep: priority.nextStep } };
        });
        const capped = leadRead.value.length >= 500 || outreachRead.value.length >= 500;
        const warnings = [
          digest.leadsShown < digest.leadsConsidered ? "Only the highest-priority lead details are shown; totals include all considered leads. Do not infer individual status for omitted leads." : "",
          capped ? "Warning: record limit reached; the digest may be incomplete." : "",
          calendarRead.status === "rejected" ? "Warning: Calendar follow-ups could not be checked. Priority may be incomplete; do not assume there are no Calendar follow-ups." : "",
        ].filter(Boolean);
        skeem = warnings.length ? { ...digest, note: [digest.note, ...warnings].join(" ") } : digest;
      } else {
        skeem = { status: "unavailable", reason: "Lead or outreach records could not be read, so SKEEM cadence status is unknown. Do not assume it." };
      }
    }

    const context = buildMosesContext({ activeSection: requestedSection, collections, skeem, focus: [...primary, 'memory', 'knowledge'], workspace: { name: workspaceName || 'Current workspace', role: membership.role } });
    const profileName = typeof user.user_metadata?.moses_name === 'string' ? user.user_metadata.moses_name.trim().slice(0, 40) : '';
    const result = await generateMosesResponse(message, context, profileName);
    const contextDiagnostics = {
      ...context.system,
      queriedCollections: selectedCollections,
      workspaceName: workspaceName || null,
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
