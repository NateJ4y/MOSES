# MOSES workspace ecosystem

The workspace is the boundary. A module reads linked canonical records using their
saved IDs, not copied summaries or similar names. Write each fact where it belongs:

- Leads and Outreach own deal progress, contact permission, and payment verification.
- Client DNA owns the client's profile and preferences.
- Digital Operations owns project progress, delivery tasks, and task ownership.
- Command reads authorized records from across the workspace and cites the record it used.

## First automatic workflow

An owner or admin confirms the paid-Won handoff in Outreach. That creates the linked
project and kickoff task once. Completing the kickoff checklist in Digital Operations
creates the next internal milestone-planning task for the same owner. The task and its
status are saved with the project under a single version check. Outreach and Client
DNA show that project's current state without separate status entry. Command can read
the exact source links. Finishing the planning task advances the suggested action to reviewing the plan. Repeating the action cannot duplicate the task; reopening
kickoff does not delete later work. No date, project completion, or payment is inferred.

## Add further workflows in this order

1. Make lead writes independent and version-checked like projects and Client DNA. Client profiles can be archived and restored without losing their saved project links.
2. Add explicit links for enquiry intake and the internal follow-up queue. Suggest the
   owner, fit and next step from evidence; automate bounded internal assignments only
   under a workspace owner's selected rule. Keep decisions and failures visible.
3. Connect delivery completion to a service-review or retention task using the same
   principles. Do not duplicate records or rewrite operator notes.
4. Add external sends, inbox providers and payments only with separately verified
   connections, explicit workspace settings and approval gates. Never retry a send of
   uncertain outcome by switching providers. MOSES does not make payment claims.

AI can summarize, classify, and recommend. Deterministic rules and permissions own
persistence, assignments and external effects. Use a durable, workspace-scoped
event/outbox when a workflow must outlive a request; the first workflow's single-row
update does not need an additional worker.
