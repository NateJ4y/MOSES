# MOSES Command: module audit and write routing

The current Command is the assistant in MOSES. Home and reviewed voice transcripts
use the same route as typed Command prompts. A request is not permission for the
model to rewrite a workspace. Reads stay scoped to the selected workspace; actual
writes go through a short list of tested actions. The action receipt says what saved,
what was only displayed elsewhere, and whether nothing changed.

| Module / surface | Verified starting point | Write routing |
| --- | --- | --- |
| Home / Command | Separate conversations; workspace-grounded answers; Home starts fresh. | Direct, complete internal follow-up or project next-action requests use the new action route. Shorter follow-up requests open the existing review form. Recents and other chats are not written. |
| Command / voice | Reviewed transcripts enter the same flow as text. | The same supported directive can be spoken with an explicit date. Interim transcript words never write. |
| Leads | Workspace lists and direct lead management. | Read and resolve an exact active lead for the task. Lead edits still need one-record version checks before Command stage writes. |
| Business Development | Pipeline and priorities use lead records. | Recompute from the saved lead rather than writing another copy. |
| Outreach / SKEEM | Drafts, pasted replies, lead/payment guards and explicit paid-sale handoff. | Keep outbound draft approval and payment guard. A future stage action should write the exact lead and log the reason, not rewrite outreach history. |
| Email | Manual logs save independently; a shared provider route is separate from owner Gmail. | No send from Command. Manually logged inbound replies can target the saved To address instead of the sender. Fix direction and recipient review, then store a durable approval and send result before enabling an owner mailbox. |
| WhatsApp | Simulation only in MOSES; Meta test sender is separate. | No send from Command. Verify the test connection and an explicitly approved send first. No Instagram scope. |
| Research | A manual provider-backed brief can enter Command as text, but the view does not persist the result or show returned source grounding. | Read/suggest only until saved findings include sources, workspace and explicit approval to create work. |
| Systems | Workflow definitions on the screen and a manual n8n trigger are not a verified action broker. | No arbitrary graph dispatch from Command. Only separately approved, scoped workflow actions may be added. |
| Digital Operations | Versioned projects; linked kickoff creates one owned internal planning task. | An explicit follow-up writes one internal task. An exact project name and explicit replacement text can update only the versioned project next action. |
| Follow-up calendar | Uses the open follow-up tasks and their saved dates. | Shows the new task without a second write. No Google Calendar or invite is created. |
| Client DNA | Versioned create/edit/archive/restore; exact delivery links are preserved. | Current prompts read it only. A future safe action can update an explicitly selected profile while preserving linked projects. |
| Knowledge | Individual documents, revisions and archive/restore. | Active records ground answers. Add explicit save/revise actions before allowing any updates. |
| Memory | Individual records, edit and pause/resume. | Active records ground answers. Do not silently save uncertain facts or infer permanent preferences. |
| Intelligence / Insights | Read views derived from the authorized workspace. | Derive after underlying saves. Do not write a duplicate status feed. |
| Settings, workspace switching and admin | Separate controls and role-gated admin operations; some Settings controls merely show a saved notice without persisting. | No AI permissions changes, account switches, destructive resets or approvals. |

## First end-to-end scenario

> Create an internal follow-up for Fictional Intake Studio on December 18, 2026 titled Confirm requirements.

1. Resolve the active workspace on the server and compare it with the originating UI.
2. Match one non-archived, contact-eligible lead and validate the explicit date and title.
3. Insert one owned internal task. An identical retry returns the existing task, even if
   it was since completed or archived; it does not replace it.
4. Show the same task in Digital Operations and the follow-up calendar.
   The calendar, lead, client profile, documents, settings and providers are not written.
5. A duplicate name, wrong workspace, unsupported compound request or blocked lead must
   leave the database unchanged. Unknown write outcomes are reported as unconfirmed.

Evidence: signed-in local Next app with a simulated auth provider and an isolated
PostgreSQL database, route and UI tests, and code review for screens without a safe
integration fixture. No real sends, external calendar events or customer data were
used. This is not an end-to-end certification of all modules.

## Add actions in order

Make lead saves versioned, then add a stage/next-action preview for the exact eligible
lead. Then add reviewed profile,
knowledge or memory updates. For multi-action requests, return an ordered preview,
target IDs and real dependency checks; never silently run a plausible fragment.
Example for the project branch: `Set the next action for project "Quote site" to "Review the delivery plan"`. It never changes the project's status, deadline, notes, linkage or task list.

External messages, booking/calendar changes and payments stay outside the automatic
internal branch until connected, verified and approved.

## Command action backlog

Workspace actions are distinct from chat controls. Starting a chat, reopening
a conversation, and submitting a transcript remain user controls. Command must
run real record operations and show what saved, what was skipped, or why it stopped.

| Slice | Command actions | Save once / update the views |
| --- | --- | --- |
| Lead next action | Change a named active lead's next action | Lead only; Leads, Business Development and Outreach read the same record |
| Lead management | Add one prospect, edit explicit fields, open the dossier, archive/restore, and open Outreach | Prospect and lead are the same entity; dedupe names, retain linked history and never guess a record |
| CRM and evidence | Safely change a stage, inspect lead scoring/priority, or record new verified evidence and recalculate | Preserve the payment/consent rules and show which evidence changed the score; no arbitrary score override |
| Internal follow-ups | Create, move, complete, and archive an internal follow-up; edit a named project's next action | Update the existing task/project where applicable; calendar uses the same task |
| Outreach | Generate, save, discard, or record a manually sent draft | Explicit history transitions; recording a send is not actually sending it; opt-out remains enforced |
| Chained actions | Log a reply, record the next step, and schedule a linked task | Resolve targets and dependencies before changes, avoid duplicate effects on retries, and disclose any skipped step |

Destructive actions should use reversible archive where possible. Actual external
sending and payment checks are separate from ordinary workspace writes.
